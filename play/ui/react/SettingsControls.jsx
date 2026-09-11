import { Checkbox } from '@radix-ui/themes';
import { createContext, useContext, useId } from 'react';
import { SETTINGS_HELP } from './settingsHelp.js';

export const SettingsHelpContext = createContext(null);

function useSettingHelp(label, description = SETTINGS_HELP[label]) {
  const showHelp = useContext(SettingsHelpContext);
  const id = useId();
  const activate = () => { if (description) showHelp?.({ title: label, description }); };
  return {
    props: { onPointerEnter: activate, onFocusCapture: activate, 'aria-describedby': id },
    description: <span id={id} className="settings-menu-accessible-help">{description}</span>,
  };
}

export function SettingsRow({ label, description, children, className = '', ...props }) {
  const help = useSettingHelp(label, description);
  return <div {...props} {...help.props} role="group" aria-label={label}
    className={`settings-menu-row ${className}`}>
    {children}{help.description}
  </div>;
}

const CATEGORY_PATHS = {
  general: 'M4 7h16M4 17h16M8 4v6m8 4v6',
  controls: 'M3 5h18v14H3zM6 9h1m3 0h1m3 0h1m3 0h1M6 12h1m3 0h1m3 0h1m3 0h1M7 16h10',
  gamepad: 'M7 7h10c3 0 5 10 3 11-2 1-4-3-5-3H9c-1 0-3 4-5 3C2 17 4 7 7 7ZM6 11h4m-2-2v4m8-3h1m1 3h1',
  audio: 'M3 9h4l5-4v14l-5-4H3zM16 8q5 4 0 8m3-11q8 7 0 14',
  graphics: 'M3 4h18v13H3zM8 21h8m-4-4v4',
};

export function SettingsCategoryIcon({ category }) {
  return <svg className="settings-menu-category-icon" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"
    strokeLinejoin="round" aria-hidden="true"><path d={CATEGORY_PATHS[category]} /></svg>;
}

// Adapted from TerraSunder's framed settings toggle; keep Radix checkbox
// semantics and the existing preference/legacy bridges behind each caller.
export function SettingsToggle({ label, description, checked, disabled, onCheckedChange }) {
  const help = useSettingHelp(label, description);
  return <label {...help.props} className="settings-menu-toggle" data-disabled={disabled || undefined}>
    <span>{label}</span>
    <span className="settings-menu-toggle-control">
      <span aria-hidden="true">{checked ? 'On' : 'Off'}</span>
      <Checkbox className="settings-menu-switch" aria-label={label}
        aria-describedby={help.props['aria-describedby']}
        checked={checked} disabled={disabled} onCheckedChange={onCheckedChange} />
    </span>
    {help.description}
  </label>;
}
