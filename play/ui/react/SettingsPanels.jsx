import {
  Button,
  Flex,
  Grid,
  Heading,
  Separator,
  Select,
  Slider,
  Text,
} from "@radix-ui/themes";
import { useEffect, useState } from "react";
import { SettingsRow, SettingsToggle } from './SettingsControls.jsx';

import {
  CONTROL_BINDING_GROUPS,
  formatControlBinding,
  generalPreferences,
} from "../../settings/GeneralPreferences.js";
import {
  LegacyCheckbox,
  LegacySlider,
} from "./SettingsLegacyControls.jsx";
import { settingsCheckboxChanged } from "./settingsStore.js";
import {
  gamepadPreferences,
} from "../../input/GamepadPreferences.js";
import { connectedGamepads } from "../../input/GamepadDiscovery.js";
import {
  STANDARD_GAMEPAD_CONTROLS,
  detectXboxRawLayout,
  gamepadSuitabilityScore,
  selectPreferredGamepad,
} from "../../input/GamepadInput.js";
import {
  graphicsPreferences,
} from "../../../src/rendering/GraphicsPreferences.js";

const LOCAL_DEBUG = Boolean(
  import.meta.env.DEV
  && typeof window !== "undefined"
  && ["127.0.0.1", "localhost", "::1"].includes(window.location.hostname),
);

function PreferenceCheckbox({ checked, label, onCheckedChange }) {
  return (
        <SettingsToggle
          label={label}
          checked={checked}
          onCheckedChange={(nextChecked) => {
            onCheckedChange(nextChecked === true);
            settingsCheckboxChanged();
          }}
        />
  );
}

export function GeneralSettings({ generalState }) {
  return (
    <Grid gap="5">
      <Grid columns={{ initial: "1", sm: "2" }} gap="4">
        <PreferenceCheckbox
          label="Dialogue Captions"
          checked={generalState.dialogueCaptions}
          onCheckedChange={(checked) => {
            generalPreferences.setDialogueCaptions(checked);
          }}
        />
        <PreferenceCheckbox
          label="Dialogue Audio"
          checked={generalState.dialogueAudio}
          onCheckedChange={(checked) => {
            generalPreferences.setDialogueAudio(checked);
          }}
        />
      </Grid>
      <Separator size="4" />
      <Grid gap="3">
        <LegacyCheckbox id="big-chat" label="Big Chat" />
        <LegacyCheckbox id="hide-controls" label="Hide Controls" />
        <LegacyCheckbox id="hide-discord" label="Hide Discord" />
        <LegacyCheckbox
          id="show-debug"
          label="Show Debug"
          defaultChecked
          wrapperId="debug-visibility-option"
        />
      </Grid>
    </Grid>
  );
}

export function ControlsSettings({
  capturingBinding,
  generalState,
  setCapturingBinding,
  captureKey,
}) {
  return (
    <Grid gap="5">
      <SettingsRow label="Mouse Sensitivity" className="settings-slider-row">
        <Flex justify="between" gap="4">
          <Text size="2" weight="medium">Mouse Sensitivity</Text>
          <Text size="2" color="teal">
            {Math.round(generalState.mouseSensitivity * 100)}%
          </Text>
        </Flex>
        <Slider
          className="settings-slider"
          value={[generalState.mouseSensitivity]}
          min={0.25}
          max={2}
          step={0.05}
          aria-label="Mouse Sensitivity"
          onValueChange={([value]) => {
            generalPreferences.setMouseSensitivity(value);
          }}
        />
      </SettingsRow>
      <Separator size="4" />
      <Grid gap="4">
        <Heading as="h3" size="2">Key Bindings</Heading>
        {CONTROL_BINDING_GROUPS.map((group) => (
          <Grid gap="2" key={group.label}>
            <Text
              size="1"
              weight="bold"
              color="gray"
              style={{ letterSpacing: "0.06em", textTransform: "uppercase" }}
            >
              {group.label}
            </Text>
            <Grid columns={{ initial: "1", sm: "2" }} gap="2">
              {group.controls
                .filter(([action]) => action !== "noClip" || LOCAL_DEBUG)
                .map(([action, label]) => (
                <SettingsRow key={action} label={label}
                  description={`Choose the keyboard key for ${label.toLowerCase()} (${group.label}). Select the current binding, then press a new key. Escape cancels.`}>
                  <Flex align="center" justify="between" gap="3">
                    <Text size="1">{label}</Text>
                    <Button
                      className="settings-menu-binding"
                      size="1"
                      variant="soft"
                      aria-label={`Rebind ${label}`}
                      onClick={() => setCapturingBinding(action)}
                      onKeyDown={(event) => captureKey(event, action)}
                      onBlur={() => {
                        if (capturingBinding === action) {
                          setCapturingBinding(null);
                        }
                      }}
                      style={{ minWidth: 92 }}
                    >
                      {capturingBinding === action
                        ? "Press a key…"
                        : formatControlBinding(generalState.bindings[action])}
                    </Button>
                  </Flex>
                </SettingsRow>
                ))}
            </Grid>
          </Grid>
        ))}
      </Grid>
    </Grid>
  );
}

function GamepadSlider({ label, value, min, max, step, format, onChange }) {
  return (
    <SettingsRow label={label} className="settings-slider-row">
      <Flex justify="between" gap="4">
        <Text size="2" weight="medium">{label}</Text>
        <Text size="2" color="teal">{format(value)}</Text>
      </Flex>
      <Slider
        className="settings-slider"
        value={[value]}
        min={min}
        max={max}
        step={step}
        aria-label={label}
        onValueChange={([next]) => onChange(next)}
      />
    </SettingsRow>
  );
}

export function GamepadSettings() {
  const [state, setState] = useState(() => gamepadPreferences.getState());
  const [gamepads, setGamepads] = useState(() => connectedGamepads());
  const gamepad = selectPreferredGamepad(
    gamepads,
    state.selectedGamepadId,
  );

  useEffect(() => gamepadPreferences.subscribe(setState), []);
  useEffect(() => {
    const refresh = () => setGamepads(connectedGamepads());
    const interval = window.setInterval(refresh, 500);
    window.addEventListener("gamepadconnected", refresh);
    window.addEventListener("gamepaddisconnected", refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("gamepadconnected", refresh);
      window.removeEventListener("gamepaddisconnected", refresh);
    };
  }, []);
  useEffect(() => {
    if (!state.selectedGamepadId && gamepad?.id && gamepadSuitabilityScore(gamepad) >= 0) {
      gamepadPreferences.setSelectedGamepadId(gamepad.id);
    }
  }, [gamepad, gamepad?.id, state.selectedGamepadId]);

  return (
    <Grid gap="5">
      <Grid gap="3">
        <Flex justify="between" align="center" gap="4">
          <PreferenceCheckbox
            label="Enable Gamepad"
            checked={state.enabled}
            onCheckedChange={(checked) => {
              gamepadPreferences.setEnabled(checked);
            }}
          />
          <SettingsRow label="Active controller">
          <Select.Root
            value={gamepad?.id}
            disabled={gamepads.length === 0}
            onValueChange={(value) => {
              gamepadPreferences.setSelectedGamepadId(value);
            }}
          >
            <Select.Trigger
              aria-label="Active controller"
              placeholder="Connect a controller"
              style={{ minWidth: "16rem", maxWidth: "24rem" }}
            />
            <Select.Content className="settings-menu-select-content" position="popper">
              {gamepads.map((option) => {
                const mappingLabel = option.mapping
                  || (detectXboxRawLayout(option) ? "Xbox layout" : "raw");
                return (
                  <Select.Item value={option.id} key={option.id}>
                    {option.id} ({mappingLabel})
                  </Select.Item>
                );
              })}
            </Select.Content>
          </Select.Root>
          </SettingsRow>
        </Flex>
      </Grid>
      <Separator size="4" />
      <Grid columns={{ initial: "1", sm: "2" }} gap="4">
        <GamepadSlider
          label="Movement Deadzone"
          value={state.movementDeadzone}
          min={0.05}
          max={0.5}
          step={0.01}
          format={(value) => `${Math.round(value * 100)}%`}
          onChange={(value) => gamepadPreferences.setMovementDeadzone(value)}
        />
        <GamepadSlider
          label="Look Deadzone"
          value={state.lookDeadzone}
          min={0.05}
          max={0.5}
          step={0.01}
          format={(value) => `${Math.round(value * 100)}%`}
          onChange={(value) => gamepadPreferences.setLookDeadzone(value)}
        />
        <GamepadSlider
          label="Look Sensitivity"
          value={state.lookSensitivity}
          min={0.25}
          max={2}
          step={0.05}
          format={(value) => `${Math.round(value * 100)}%`}
          onChange={(value) => gamepadPreferences.setLookSensitivity(value)}
        />
        <PreferenceCheckbox
          label="Invert Vertical Look"
          checked={state.invertLookY}
          onCheckedChange={(checked) => {
            gamepadPreferences.setInvertLookY(checked);
          }}
        />
      </Grid>
      <Separator size="4" />
      {Object.entries(STANDARD_GAMEPAD_CONTROLS).map(([mode, controls]) => (
        <Grid gap="2" key={mode}>
          <Heading as="h3" size="2">
            {{ onFoot: "On Foot", forklift: "Forklift", pool: "Pool", combat: "Combat" }[mode]}
          </Heading>
          <Grid columns={{ initial: "1", sm: "2" }} gap="2">
            {controls.map(([control, action]) => (
              <SettingsRow key={control} label={control}
                description={`${action} using ${control} in ${{ onFoot: 'on-foot', forklift: 'forklift', pool: 'pool', combat: 'combat' }[mode]} mode. These are the standard controller bindings.`}>
                <Flex justify="between" gap="3">
                  <Text size="1" weight="bold">{control}</Text>
                  <Text size="1" color="gray" align="right">{action}</Text>
                </Flex>
              </SettingsRow>
            ))}
          </Grid>
        </Grid>
      ))}
    </Grid>
  );
}

const GRAPHICS_SELECTS = [
  { key: 'graphicsMode', label: 'Graphics mode', set: value => graphicsPreferences.setGraphicsMode(value),
    options: [['enhanced', 'Enhanced'], ['classic', 'Classic']] },
  { key: 'enhancedShadows', label: 'Enhanced shadows', set: value => graphicsPreferences.setEnhancedShadows(value),
    options: [['high', 'High'], ['medium', 'Medium'], ['off', 'Off']] },
  { key: 'antiAliasing', label: 'Anti-aliasing', set: value => graphicsPreferences.setAntiAliasing(value),
    options: [['off', 'Off'], ['fxaa', 'FXAA'], ['msaa2', '2× MSAA'], ['msaa4', '4× MSAA']] },
  { key: 'textureFiltering', label: 'Texture filtering', set: value => graphicsPreferences.setTextureFiltering(value),
    options: [['performance', 'Performance (1×)'], ['balanced', 'Balanced (4×)'], ['high', 'High (8×)']] },
  { key: 'renderResolution', label: 'Render resolution', set: value => graphicsPreferences.setRenderResolution(value),
    options: [['highDpi', 'High DPI (up to 2×)'], ['standard', 'Standard (1×)'], ['low', 'Low (0.8×)']] },
];

export function GraphicsSettings() {
  const [state, setState] = useState(() => graphicsPreferences.getState());
  useEffect(() => graphicsPreferences.subscribe(setState), []);
  return (
    <Grid gap="4">
      {GRAPHICS_SELECTS.map(setting => (
        <SettingsRow key={setting.key} label={setting.label}>
          <Flex justify="between" align="center" gap="4" wrap="wrap">
            <Text size="2" weight="bold">{setting.label}</Text>
            <Select.Root value={state[setting.key]} onValueChange={value => {
              setting.set(value);
              settingsCheckboxChanged();
            }}>
              <Select.Trigger aria-label={setting.label} />
              <Select.Content className="settings-menu-select-content" position="popper">
                {setting.options.map(([value, label]) => <Select.Item key={value} value={value}>{label}</Select.Item>)}
              </Select.Content>
            </Select.Root>
          </Flex>
        </SettingsRow>
      ))}
      <PreferenceCheckbox
        label="Remember graphics mode on login"
        checked={state.rememberGraphicsMode}
        onCheckedChange={(checked) => {
          graphicsPreferences.setRememberGraphicsMode(checked);
        }}
      />
      <PreferenceCheckbox label="Enable Mipmaps" checked={state.mipmaps}
        onCheckedChange={checked => graphicsPreferences.setMipmaps(checked)} />
      <PreferenceCheckbox label="Dynamically Adjust Render Resolution" checked={state.dynamicResolution}
        onCheckedChange={checked => graphicsPreferences.setDynamicResolution(checked)} />
    </Grid>
  );
}

export function AudioSettings() {
  return (
    <Grid id="music-controls" gap="5">
      <LegacyCheckbox id="footsteps-muted" label="Mute Footsteps" />
      <LegacyCheckbox
        id="forklift-reverse-muted"
        label="Mute Forklift Backing Alarm"
      />
      <LegacySlider
        id="overall-volume"
        label="Overall Volume"
        defaultValue="1"
        muteId="mute-all"
      />
      <LegacySlider
        id="music-volume"
        label="Background Music Volume"
        defaultValue="0.55"
        muteId="music-muted"
      />
      <LegacySlider
        id="dialogue-volume"
        label="Dialogue Volume"
        defaultValue="0.5"
        muteId="dialogue-muted"
      />
      <LegacySlider
        id="ambient-volume"
        label="Ambient Volume"
        defaultValue="0.5"
        muteId="ambient-muted"
      />
      <LegacySlider
        id="sound-effects-volume"
        label="Sound Effects Volume"
        defaultValue="0.5"
        muteId="sound-effects-muted"
      />
      <LegacySlider
        id="arcade-bg-volume"
        label="Arcade Background Volume"
        defaultValue="0.18"
        muteId="arcade-bg-muted"
        wrapperId="arcade-bg-volume-row"
        muteWrapperId="arcade-bg-muted-row"
      />
      <LegacySlider
        id="tv-volume"
        label="TV and Cinema Volume"
        defaultValue="0.18"
        muteId="tv-muted"
      />
    </Grid>
  );
}
