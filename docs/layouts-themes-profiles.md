---
title: Layouts, themes and profiles
summary: Arrange Home, change how the island looks, and let both change by themselves.
section: The app
order: 51
---

| | What it holds | Where |
|---|---|---|
| Layout | Which widgets are on Home, and on which page | **Settings › Home** |
| Theme | Colours, text and shapes | **Settings › Appearance** |
| Profile | One layout, one theme, the size of Home, what the closed island shows while nothing is live, and what may open the island by itself | **Settings › Home**, under **Profiles** |

## Layouts

Five come with the app: Classic, Minimal, Focus, Creator and Developer. Choose one, then press **Edit Home** to move, add and remove widgets in the island itself. **Edit Here** does the same in the window, at twice the size. Choosing a layout or a theme changes the [profile](#profiles) that is on.

A layout has up to 6 pages. Home has three sizes, and each has its own arrangement of the same layout:

| Size of Home | Cells |
|---|---|
| Small | 6 wide, 2 high |
| Medium | 8 wide, 2 high |
| Large | 10 wide, 3 high |

If you have arranged only one of them, the app works out the other two.

## Themes

Classic, Midnight Tiles, Glass, Mono and Vivid come with the app. The editor changes the island while you try things. This is all that a theme holds, with the value of Classic first:

| Field | Values |
|---|---|
| `skin` | `black`, `glass`. Glass needs macOS 26 and a display without a notch |
| `tint_strength` | `subtle`, `none`, `strong`: how much of its colour a card gets |
| `glow` | `soft`, `off`, `vivid`: the light behind the artwork |
| `accent` | `reference` for red, `system` for the colour of your Mac, `artwork`, or `#RRGGBB` |
| `event_chips` | `calendar`, `accent`: the colour of events |
| `icon_style` | `hierarchical`, `monochrome`, `multicolour` |
| `type_scale` | `m`, `s`, `l`, `xl` |
| `type_face` | `sf_pro`, `rounded`, `mono` |
| `number_weight` | `thin`, `light`, `regular` |
| `dividers` | `hairline`, `none`, `dotted` |
| `widget_backdrop` | `none`, `tile`, `outline` |
| `corner_style`, `corner_scale` | `continuous`, `round`, `tight`, and a size from 0.7 to 1.3 |
| `shadow` | `soft`, `off` |
| `pill_scale` | The size of the closed island, from 0.9 to 1.15 |
| `wing_cap_left`, `wing_cap_right` | How far it may grow to each side of the notch, from 0 to 64 points |
| `grow_left_only` | `true` keeps it away from the icons of your menu bar |
| `name`, `v` | Its name, and the format, which is 1 |

## Profiles

A profile turns itself on when one of its rules fits:

- at certain times, on the days that you choose,
- while an app is in front,
- while a certain display is connected, any external one, or none,
- on battery, or in Low Power Mode,
- in a Focus. Add the Inkbead filter to the Focus in System Settings, and choose the profile there.

The app checks the profiles from the top, and the first that fits is on. When none fits, it is the first one without rules. A profile that you choose by hand stays on until you choose **Automatic** again.

## Share one

**Export…** in the menu of a layout or a theme makes a file, and **Import…** opens one. You see it before anything is kept. If you already have one with the same name, the new one gets a number.

The file has nothing personal in it. It leaves out what you typed into a widget, such as a city or a name, and every link and Shortcut that a click opens. It names the plugins that its widgets come from, and it brings none of them along. Until you install such a plugin, an empty widget with its name takes its place.

**Your whole setup** puts all layouts, themes, profiles and settings into one file. When you import it, it takes the place of your profiles, your settings, and the layouts and themes with the same names. Your plugins, your history, the tray and your keys stay as they are.

**Reset…** goes back to how the app came: one page, Home, the theme, or everything. The app keeps how things were before each reset and import, ten times back, under **Earlier setups**.

## The files

An exported layout is a JSON file that ends in `.inkbeadlayout`:

```json kind="layout"
{
  "v": 1,
  "name": "Desk",
  "designed_for": "medium",
  "requires": ["kate.load"],
  "sizes": {
    "medium": {
      "pages": [
        {
          "name": "Home",
          "symbol": "house",
          "widgets": [
            {"kind": "inkbead.now-playing.classic", "x": 0, "y": 0, "w": 4, "h": 2},
            {"kind": "inkbead.clock", "x": 4, "y": 0, "w": 2, "h": 2},
            {"kind": "kate.load/load", "x": 6, "y": 0, "w": 2, "h": 2, "options": {"title": "This Mac"}}
          ]
        }
      ]
    }
  }
}
```

`kind` is a widget of the app, or the id of a plugin, a slash, and the id of its widget. A theme ends in `.inkbeadtheme`. It needs only the fields that differ from Classic:

```json kind="theme"
{
  "v": 1,
  "name": "Night",
  "accent": "#7AA2F7",
  "type_face": "rounded",
  "widget_backdrop": "tile"
}
```

The profiles are together in one file, which is only a part of a whole setup, a file that ends in `.inkbeadsetup`:

```json kind="profiles"
{
  "v": 1,
  "profiles": [
    {
      "name": "Work",
      "layout": "Developer",
      "theme": "Mono",
      "home_size": "large",
      "idle_face": {"left": "clock", "right": "next_event"},
      "alert_policy": "approvals_only",
      "rules": [
        {"when": "time", "days": ["mon", "tue", "wed", "thu", "fri"], "from": "09:00", "to": "17:00"}
      ]
    },
    {"name": "Everyday"}
  ]
}
```

`idle_face` says what stands on each side of the notch while nothing is live. With `"show": "menu_bar"` beside `left` and `right` it does so only while the pointer is in the menu bar. A side can also name a widget with one number, such as `"left": "example.game-players/players"`. While that number is missing, or hidden because you are presenting, the side shows what `left_before` or `right_before` names.

[schema](../schema) has every field of all three. To put a layout or a theme into the plugin store, see [CONTRIBUTING.md](../CONTRIBUTING.md#layouts-and-themes).
