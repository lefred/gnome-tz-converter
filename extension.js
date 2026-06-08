import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import GWeather from 'gi://GWeather?version=4.0';
import St from 'gi://St';

import {Extension, gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

const CLOCK_SCHEMA = 'org.gnome.shell.world-clocks';
const CLOCK_KEY = 'locations';

const TimeConverterIndicator = GObject.registerClass(
class TimeConverterIndicator extends PanelMenu.Button {
    _init(extension) {
        super._init(0.0, _('World Clock Time Converter'));

        this._extension = extension;
        this._world = GWeather.Location.get_world();
        this._settings = new Gio.Settings({schema_id: CLOCK_SCHEMA});
        this._locationsChangedId = this._settings.connect(`changed::${CLOCK_KEY}`, () => {
            this._loadLocations();
            this._rebuildSourceMenu();
            this._convert();
        });

        this._locations = [];
        this._sourceIndex = 0;
        this._resultRows = [];

        this._panelLabel = new St.Label({
            text: 'TZ',
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'tzc-panel-label',
        });
        this.add_child(this._panelLabel);

        this._buildMenu();
        this._loadLocations();
        this._rebuildSourceMenu();
        this._convert();
    }

    destroy() {
        if (this._locationsChangedId) {
            this._settings.disconnect(this._locationsChangedId);
            this._locationsChangedId = 0;
        }

        super.destroy();
    }

    _buildMenu() {
        const titleItem = new PopupMenu.PopupBaseMenuItem({
            reactive: false,
            can_focus: false,
            style_class: 'tzc-title-item',
        });
        titleItem.add_child(new St.Label({
            text: _('Time Converter'),
            style_class: 'tzc-title',
        }));
        this.menu.addMenuItem(titleItem);

        const inputItem = new PopupMenu.PopupBaseMenuItem({
            reactive: false,
            can_focus: false,
            style_class: 'tzc-input-item',
        });
        this._entry = new St.Entry({
            hint_text: _('14:30 or 2026-06-02 2:30 PM'),
            can_focus: true,
            style_class: 'tzc-entry',
            x_expand: true,
            track_hover: true,
        });
        this._entry.clutter_text.connect('activate', () => this._convert());
        this._entry.clutter_text.connect('text-changed', () => this._convert());
        inputItem.add_child(this._entry);
        this.menu.addMenuItem(inputItem);

        this._sourceMenu = new PopupMenu.PopupSubMenuMenuItem(_('From'));
        this.menu.addMenuItem(this._sourceMenu);

        this._statusItem = new PopupMenu.PopupBaseMenuItem({
            reactive: false,
            can_focus: false,
            style_class: 'tzc-status-item',
        });
        this._statusLabel = new St.Label({
            text: '',
            style_class: 'tzc-status',
        });
        this._statusItem.add_child(this._statusLabel);
        this.menu.addMenuItem(this._statusItem);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        this._resultsSection = new PopupMenu.PopupMenuSection();
        this.menu.addMenuItem(this._resultsSection);
    }

    _loadLocations() {
        const previousSource = this._locations[this._sourceIndex]?.timezone;
        this._locations = [];

        this._addLocalLocation();

        for (const variant of this._settings.get_value(CLOCK_KEY).deepUnpack()) {
            const location = this._world.deserialize(variant);
            if (!location)
                continue;

            const timezone = location.get_timezone_str();
            if (!timezone)
                continue;

            if (this._locations.some(clock => clock.timezone === timezone))
                continue;

            this._locations.push({
                name: location.get_name() ?? timezone,
                timezone,
            });
        }

        if (previousSource) {
            const sourceIndex = this._locations.findIndex(clock =>
                clock.timezone === previousSource);
            this._sourceIndex = sourceIndex >= 0 ? sourceIndex : 0;
        } else {
            this._sourceIndex = 0;
        }
    }

    _addLocalLocation() {
        const timezone = GLib.TimeZone.new_local();
        const timezoneId = timezone.get_identifier();
        if (!timezoneId)
            return;

        this._locations.push({
            name: _('Current Location'),
            timezone: timezoneId,
            isLocal: true,
        });
    }

    _rebuildSourceMenu() {
        this._sourceMenu.menu.removeAll();

        if (this._locations.length === 0) {
            const item = new PopupMenu.PopupMenuItem(_('No World Clocks configured'));
            item.setSensitive(false);
            this._sourceMenu.menu.addMenuItem(item);
            this._sourceMenu.label.text = _('From');
            return;
        }

        for (let i = 0; i < this._locations.length; i++) {
            const clock = this._locations[i];
            const item = new PopupMenu.PopupMenuItem(`${clock.name} (${clock.timezone})`);
            item.setOrnament(i === this._sourceIndex
                ? PopupMenu.Ornament.CHECK
                : PopupMenu.Ornament.NONE);
            item.connect('activate', () => {
                this._sourceIndex = i;
                this._rebuildSourceMenu();
                this._convert();
            });
            this._sourceMenu.menu.addMenuItem(item);
        }

        const source = this._locations[this._sourceIndex];
        this._sourceMenu.label.text = `${_('From')} ${source.name}`;
    }

    _convert() {
        this._clearResults();

        if (this._locations.length === 0) {
            this._setStatus(_('Add clocks in GNOME Clocks or Settings first.'));
            return;
        }

        const source = this._locations[this._sourceIndex];
        const parsed = this._parseInput(this._entry.get_text(), source.timezone);
        if (!parsed.ok) {
            this._setStatus(parsed.message);
            return;
        }

        this._setStatus(`${_('Converted from')} ${source.timezone}`);

        for (const clock of this._locations)
            this._addResult(clock, parsed.dateTime);
    }

    _parseInput(text, timezoneId) {
        const input = text.trim();
        if (input.length === 0)
            return this._nowInZone(timezoneId);

        const match = input.match(/^(?:(\d{4})-(\d{1,2})-(\d{1,2})\s+)?(\d{1,2})(?::(\d{2}))?\s*([AaPp][Mm])?$/);
        if (!match)
            return {ok: false, message: _('Use HH:MM, H AM, or YYYY-MM-DD HH:MM.')};

        let [, yearText, monthText, dayText, hourText, minuteText, meridiem] = match;
        let hour = Number.parseInt(hourText, 10);
        const minute = minuteText ? Number.parseInt(minuteText, 10) : 0;

        if (meridiem) {
            if (hour < 1 || hour > 12 || minute > 59)
                return {ok: false, message: _('Enter a valid 12-hour time.')};

            const marker = meridiem.toLowerCase();
            if (marker === 'am' && hour === 12)
                hour = 0;
            else if (marker === 'pm' && hour !== 12)
                hour += 12;
        } else if (hour > 23 || minute > 59) {
            return {ok: false, message: _('Enter a valid 24-hour time.')};
        }

        const timezone = GLib.TimeZone.new_identifier(timezoneId);
        if (!timezone)
            return {ok: false, message: `${_('Unsupported timezone:')} ${timezoneId}`};

        let year;
        let month;
        let day;
        if (yearText) {
            year = Number.parseInt(yearText, 10);
            month = Number.parseInt(monthText, 10);
            day = Number.parseInt(dayText, 10);
        } else {
            const now = GLib.DateTime.new_now(timezone);
            year = now.get_year();
            month = now.get_month();
            day = now.get_day_of_month();
        }

        const dateTime = GLib.DateTime.new(timezone, year, month, day, hour, minute, 0);
        if (!dateTime)
            return {ok: false, message: `${_('That local time does not exist in')} ${timezoneId}.`};

        if (dateTime.get_hour() !== hour || dateTime.get_minute() !== minute)
            return {ok: false, message: `${_('That local time is ambiguous in')} ${timezoneId}. ${_('Add a date or choose another time.')}`};

        return {ok: true, dateTime};
    }

    _nowInZone(timezoneId) {
        const timezone = GLib.TimeZone.new_identifier(timezoneId);
        if (!timezone)
            return {ok: false, message: `${_('Unsupported timezone:')} ${timezoneId}`};

        return {
            ok: true,
            dateTime: GLib.DateTime.new_now(timezone),
        };
    }

    _addResult(clock, sourceDateTime) {
        const timezone = GLib.TimeZone.new_identifier(clock.timezone);
        if (!timezone)
            return;

        const converted = sourceDateTime.to_timezone(timezone);
        const item = new PopupMenu.PopupBaseMenuItem({
            reactive: false,
            can_focus: false,
            style_class: 'tzc-result-item',
        });

        const box = new St.BoxLayout({
            vertical: true,
            x_expand: true,
            style_class: 'tzc-result-box',
        });
        box.add_child(new St.Label({
            text: clock.name,
            style_class: 'tzc-result-name',
        }));
        box.add_child(new St.Label({
            text: clock.timezone,
            style_class: 'tzc-result-zone',
        }));

        item.add_child(box);
        item.add_child(new St.Label({
            text: converted.format('%a %Y-%m-%d %H:%M'),
            x_align: Clutter.ActorAlign.END,
            style_class: 'tzc-result-time',
        }));

        this._resultRows.push(item);
        this._resultsSection.addMenuItem(item);
    }

    _clearResults() {
        for (const row of this._resultRows)
            row.destroy();

        this._resultRows = [];
    }

    _setStatus(text) {
        this._statusLabel.text = text;
        this._statusItem.visible = text.length > 0;
    }
});

export default class TimeConverterExtension extends Extension {
    enable() {
        this._indicator = new TimeConverterIndicator(this);
        Main.panel.addToStatusArea(this.uuid, this._indicator);
    }

    disable() {
        this._indicator?.destroy();
        this._indicator = null;
    }
}
