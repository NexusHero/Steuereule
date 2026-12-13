// GENERATED from _ds_manifest.json via @steuereule/tokens — do not edit by hand.
export const theme = {
  "space": {
    "s1": 4,
    "s2": 8,
    "s3": 12,
    "s4": 16,
    "s5": 24,
    "s6": 32,
    "s7": 48,
    "kontur": 1
  },
  "radius": {
    "s": 10,
    "m": 14,
    "lg": 20,
    "pille": 999
  },
  "size": {
    "xs": 12,
    "s": 14,
    "m": 16,
    "l": 18,
    "xl": 24,
    "2xl": 28,
    "3xl": 34,
    "held": 52
  },
  "font": {
    "display": "\"Geist\", system-ui, -apple-system, \"Segoe UI\", sans-serif",
    "text": "\"Geist\", system-ui, -apple-system, \"Segoe UI\", sans-serif",
    "mono": "\"Geist Mono\", ui-monospace, Menlo, monospace"
  },
  "weight": {
    "normal": "400",
    "halb": "500",
    "fett": "600",
    "schwer": "600"
  },
  "leading": {
    "eng": 1.05,
    "normal": 1.45
  },
  "tracking": {
    "display": "-0.03em",
    "label": "0.08em"
  },
  "duration": {
    "schnell": 120,
    "flott": 220,
    "auftritt": 380
  },
  "easing": {
    "feder": [
      0.34,
      1.56,
      0.64,
      1
    ],
    "zack": [
      0.2,
      0.9,
      0.3,
      1
    ]
  },
  "breakpoint": {
    "s": 375,
    "m": 768,
    "l": 1280
  },
  "light": {
    "color": {
      "grund": "#ffffff",
      "karte": "#ffffff",
      "tinte": "#000000",
      "tinte2": "#3d3d45",
      "linie": "#8c8c96",
      "linieWeich": "#d0d0d6",
      "funkeAktion": "#c9f229",
      "funke": "#c9f229",
      "funkeHell": "#e3fa8d",
      "funkeWeich": "#f2fbd2",
      "funkeTinte": "#40510a",
      "nacht": "#0f0f14",
      "nachtKarte": "#191920",
      "nachtText": "#ededf3",
      "nachtLinie": "#2a2a31",
      "ki": "#5c5c66",
      "kiWeich": "#ececf0",
      "kiLinie": "#d4d4da",
      "kiTinte": "#3a3a44",
      "ok": "#17703d",
      "okWeich": "#def4e2",
      "warn": "#7d5b00",
      "warnWeich": "#e9e9ee",
      "fehler": "#c22a21",
      "fehlerWeich": "#fde3de",
      "karteHoch": "#ffffff",
      "flaeche": "#ffffff",
      "linieFeld": "#6e6e78",
      "schleier": "#0f0f14"
    },
    "shadow": {
      "hart": {
        "shadowColor": "#000000",
        "shadowOffset": {
          "width": 0,
          "height": 0
        },
        "shadowOpacity": 1,
        "shadowRadius": 0,
        "elevation": 0
      },
      "hartS": {
        "shadowColor": "#000000",
        "shadowOffset": {
          "width": 0,
          "height": 0
        },
        "shadowOpacity": 1,
        "shadowRadius": 0,
        "elevation": 0
      },
      "hartL": {
        "shadowColor": "#000000",
        "shadowOffset": {
          "width": 0,
          "height": 0
        },
        "shadowOpacity": 1,
        "shadowRadius": 0,
        "elevation": 0
      },
      "ki": {
        "shadowColor": "#5c5c66",
        "shadowOffset": {
          "width": 0,
          "height": 0
        },
        "shadowOpacity": 1,
        "shadowRadius": 0,
        "elevation": 0
      }
    }
  },
  "dark": {
    "color": {
      "grund": "#1b1b22",
      "karte": "#1b1b22",
      "tinte": "#ffffff",
      "tinte2": "#c4c4ce",
      "linie": "#5a5a66",
      "linieWeich": "#3a3a45",
      "funkeAktion": "#b1d248",
      "funke": "#bfe336",
      "funkeHell": "#e3fa8d",
      "funkeWeich": "#212617",
      "funkeTinte": "#d9f077",
      "nacht": "#191920",
      "nachtKarte": "#26262f",
      "nachtText": "#ededf3",
      "nachtLinie": "#33333c",
      "ki": "#a0a0ac",
      "kiWeich": "#23232b",
      "kiLinie": "#3c3c45",
      "kiTinte": "#c8c8d2",
      "ok": "#3dba74",
      "okWeich": "#143020",
      "warn": "#b5861a",
      "warnWeich": "#23232b",
      "fehler": "#e96a61",
      "fehlerWeich": "#3b1512",
      "karteHoch": "#1b1b22",
      "flaeche": "#1b1b22",
      "linieFeld": "#8e8e9a",
      "schleier": "#000000"
    },
    "shadow": {
      "hart": {
        "shadowColor": "#ffffff",
        "shadowOffset": {
          "width": 0,
          "height": 0
        },
        "shadowOpacity": 1,
        "shadowRadius": 0,
        "elevation": 0
      },
      "hartS": {
        "shadowColor": "#ffffff",
        "shadowOffset": {
          "width": 0,
          "height": 0
        },
        "shadowOpacity": 1,
        "shadowRadius": 0,
        "elevation": 0
      },
      "hartL": {
        "shadowColor": "#ffffff",
        "shadowOffset": {
          "width": 0,
          "height": 0
        },
        "shadowOpacity": 1,
        "shadowRadius": 0,
        "elevation": 0
      },
      "ki": {
        "shadowColor": "#a0a0ac",
        "shadowOffset": {
          "width": 0,
          "height": 0
        },
        "shadowOpacity": 1,
        "shadowRadius": 0,
        "elevation": 0
      }
    }
  }
} as const

export type Theme = typeof theme
export type ThemeMode = 'light' | 'dark'

/** Colour + shadow for a given mode; the scales (space, size, …) are mode-invariant. */
export function modeTokens(mode: ThemeMode) {
  return mode === "dark" ? theme.dark : theme.light
}
