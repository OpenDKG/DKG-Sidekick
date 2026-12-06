// SPDX-License-Identifier: GPL-3.0-or-later
import { createContext, useContext } from 'react';
import type { UiCustomization, WorkspaceMode } from '@dkg-mini/shared';
import {
  DEFAULT_UI_CUSTOMIZATION,
  isLightSurfaceTheme,
  resolveModeTheme,
  type SidekickSurfaceTheme,
} from './theme';

export const UiCustomizationContext = createContext<UiCustomization>(DEFAULT_UI_CUSTOMIZATION);
export const UiThemeContext = createContext<SidekickSurfaceTheme>('midnight');

export function useResolvedModeTheme(
  mode: WorkspaceMode,
  override?: UiCustomization,
): ReturnType<typeof resolveModeTheme> {
  const ctxCustomization = useContext(UiCustomizationContext);
  const surfaceTheme = useContext(UiThemeContext);
  return resolveModeTheme(mode, override ?? ctxCustomization, isLightSurfaceTheme(surfaceTheme));
}
