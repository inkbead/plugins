---
title: Home widgets from a script
summary: A widget on Home that shows whatever a small program on your Mac finds out.
section: Send
order: 28
---

A card is there while something happens. A widget stays on Home. It comes from a plugin, and the shortest plugin is a script: a folder with two files.

A number from a web service needs no script. A [recipe](make-a-recipe.md) does that without code, runs in a sandbox and can be shared in the plugin store.

## A folder with two files

This one shows how busy your Mac is. `manifest.json` says what it is and how often it runs:

```json file="kate.load/manifest.json" kind="manifest"
{
  "id": "kate.load",
  "name": "Load",
  "version": "1.0.0",
  "type": "script",
  "run": "./load.sh",
  "interval": 30,
  "widgets": [{"id": "load", "name": "Load", "sizes": ["1x1", "2x2"]}]
}
```

`load.sh` prints the widget as one line of JSON:

```sh file="kate.load/load.sh"
#!/bin/sh
# JSON writes 0.5, also on a Mac that writes 0,5.
export LC_ALL=C
load=$(sysctl -n vm.loadavg | awk '{ print $2 }')
cores=$(sysctl -n hw.ncpu)
share=$(awk "BEGIN { share = $load / $cores; print (share > 1 ? 1 : share) }")

cat <<END
{"widget": {"id": "load", "title": "Load", "layout": {"1x1": [{"type": "gauge", "value": $share, "text": "$load", "label": "Load"}], "2x2": [{"type": "stat", "label": "Load", "value": "$load"}, {"type": "progress", "value": $share}, {"type": "text", "text": "$cores cores"}]}}}
END
```

Run it in a terminal first. What you see there is what the app gets:

```sh
sh kate.load/load.sh
```

```text
{"widget": {"id": "load", "title": "Load", "layout": {"1x1": …
```

## Put it on Home

1. Drop the folder on **Settings › Plugins**, or choose it under **Add from a file**.
2. Read what the sheet says. A script runs as you, and nothing limits it. Then press **Run as Me**.
3. On the page of the plugin, press **Add to Home**. You can move the widget and choose its size like any other.

After a change to the script, drop the folder again. While you are still writing it, use `inkbead dev kate.load`: it runs the script out of your folder, and once more each time you save. [Script plugins](script-plugins.md) has the rest: settings, secrets, buttons, and what happens when a script fails.

## The widget

| Field | What it takes |
|---|---|
| `id` | Required. The same `id` as in the manifest. Sending it again replaces the widget |
| `title` | Required. The name in the list of widgets, up to 40 characters. It is not drawn on the widget, so put a label into the layout |
| `layout` | Required. A list of [blocks](layout-blocks.md), or one list for each size, as above |
| `size` | The size it is made for, as width and height in cells of Home. Without it, `2x2` |
| `sizes` | The sizes that a user can choose, up to 6. The largest is `10x3` |
| `tint` | The colour of bars, charts and gauges: a name from the palette, or `#RRGGBB` |
| `url` | Opened by a click on the widget |
| `icon` | As in [the card](activity.md#how-it-looks) |
| `refresh` | Seconds, 10 to 604800. For a pushed widget: it dims after three times this long without an update. How often a plugin runs is in its manifest. |
| `sensitive` | `true` for what others should not read: while the user is presenting, only the title is shown |
| `v` | The version of this format, which is 1 |

`size`, `sizes` and `icon`: for a plugin's widget the manifest decides these; what the plugin sends is not used. They are for a widget that a program [pushes](local-api.md#widgets).

One size of a layout holds up to 12 blocks. What does not fit into the widget is left out, the last block first, but a chart keeps its place and the texts over it go before it. So put the most important one at the top, and give `1x1` a layout of its own with one block.

A plugin can have ten widgets, and one can be 64 KB.

## As soon as it changes

With `"streaming": true` in the manifest the script runs all the time instead of every `interval` seconds. Each line it prints updates the widget at once:

```sh file="kate.battery/battery.sh"
#!/bin/sh
while true; do
  percent=$(pmset -g batt | grep -o '[0-9]*%' | head -1)
  echo "{\"widget\": {\"id\": \"battery\", \"title\": \"Battery\", \"layout\": [{\"type\": \"stat\", \"label\": \"Battery\", \"value\": \"${percent:-none}\"}]}}"
  sleep 10
done
```

If it ends by itself, the app starts it again at the next `interval`.
