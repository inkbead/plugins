# My plugin

How much space is free on this Mac's disk.

## What you see

- **A card** in the island with the free space and a bar that shows how full the disk is.
- **The widget "Disk"** with the same as a round meter.

Both turn red when little is left.

## What to enter

**Turn red below:** in gigabytes, 20 by default.

## What it does on your Mac

It runs a small program, `disk.sh`, as you, once a minute. It reads the size of the disk, changes nothing and contacts nobody. The app asks before it runs, and again whenever a file changes.
