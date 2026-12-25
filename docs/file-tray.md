---
title: The file tray
summary: Drop files, text and links on the notch, and pick them up again somewhere else.
section: The app
order: 50
---

The tray is a place to put something down while you go and find where it belongs. It is the **Tray** tab of the open island.

## Put something in

Drag files, pictures, links or text to the notch. The island opens and shows where to let go. You can also:

- press **⌘V** in the tray,
- choose files with the **+**, or with **Choose Files…** in the menu **⋯**,
- use the command, which prints how many files are in:

```sh skip="the test app has no file tray"
inkbead tray add report.pdf photos/
```

- run the Shortcuts action **Add to Tray**.

The tray holds a link to your file and not a copy, so it takes no space, and a change to the file shows at once. If you delete the file, the tray says **Missing**. What has no file of its own, such as text or a picture from a web page, is kept as a copy.

## Take it out

Drag it where you need it. It then leaves the tray, unless it is pinned. These work too:

| Do this | What happens |
|---|---|
| Double-click, or **⌘O** | Opens it |
| **Space** | Quick Look |
| **Return** | Changes the name. For a link to your file, this renames your file |
| **⌘C** | Copies it, to paste it elsewhere |
| **⌘R** | Shows it in the Finder |
| **⌘⌫** | Takes it out of the tray |
| **⌘Z** | Undoes the last removal |

A right click shows all that you can do with an item: open it with another app, share it, pin it, or stack several together.

## Do something with it

While you drag over the island, three buttons are beside the tray: **AirDrop**, **Share…** and **Actions**. Let go on one of them to use it. In **Settings › File Tray** you can take Messages, Mail or Notes in place of one.

**Actions** makes something new and leaves the original as it is:

| Action | For |
|---|---|
| **Zip** | Everything |
| **Copy Path** | Files |
| **Copy Text** | Text files up to 10 MB, PDFs up to 20 pages, and the words in a picture |
| **PNG**, **JPEG**, **HEIC** | Pictures |
| **50%**, **25%** | Pictures, in half or a quarter of the size |
| **1024 px**, **2048 px**, **Other…** | Pictures, with this many pixels on the longest side |

## What you copy

**Keep what you copy**, off at first, adds **Clips** to the tray: the last 50 things that you copied, for a day. They stay on this Mac. What an app marks as private, such as a password manager does, is never kept, and you can name more apps to skip. macOS asks once whether the app may read the clipboard.

A click on a clip copies it again. **Keep in Files** in its menu puts it into the tray for good.

## How long things stay

| Setting | At first | What it does |
|---|---|---|
| **Remove after** | 1 day | From one hour to 30 days, or never |
| **Remove when dragged out** | On | Off keeps an item that you used |
| **Clear when Inkbead quits** | Off | Empties the tray at the end |
| **Keep files as** | Links to the originals | Copies stay when the original is gone, and need space |
| **Items** | 200 | When the tray is full, the oldest item leaves |
| **Space for copies** | 2 GB | For everything that is kept as a copy |
| **Add new screenshots** | Off | Puts each one into the tray for 10 minutes |

A pinned item stays until you remove it. Copies that leave go to the Trash. Your own files are never deleted, except when you choose **Move Original to Trash…** yourself.

**Show downloads**, further down, shows the progress of downloads in the island. It can add the finished ones to the tray.
