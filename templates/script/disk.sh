#!/bin/sh
# How much space is free on this Mac's disk. It works as it is: change one thing, save, and look at the island.
#
# Every line it prints is one JSON object: a card, {"widget": …} for a widget, or {"end": "disk"} to take the card away.
# Anything else it prints goes to the plugin's log. Run ./disk.sh in a terminal to see the lines.

# JSON writes 0.5, also on a Mac that writes 0,5.
export LC_ALL=C

# The settings, as JSON. plutil is part of macOS and can read it. A secret would be in INKBEAD_SECRET_ and its key, and the
# id of a button that somebody pressed in INKBEAD_ACTION.
warn_below=$(printf '%s' "$INKBEAD_SETTINGS_JSON" | plutil -extract warnBelow raw -o - - 2>/dev/null) || warn_below=20

# What is free in gigabytes, and how full the disk is: in percent, and from 0 to 1.
read -r free percent full <<END
$(df -g /System/Volumes/Data | awk 'NR == 2 { print $4, $5 + 0, $5 / 100 }')
END

tint=accent
if [ "$free" -lt "$warn_below" ]; then tint=red; fi

cat <<END
{"id": "disk", "title": "Disk", "value": "$free GB", "detail": "$percent% full", "progress": $full, "icon": "internaldrive", "tint": "$tint"}
{"widget": {"id": "disk", "title": "Disk", "tint": "$tint", "layout": [{"type": "gauge", "value": $full, "text": "$percent%", "label": "$free GB free"}]}}
END
