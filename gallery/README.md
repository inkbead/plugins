# Running the gallery

For the people who merge and sign. To make a plugin, a layout or a theme, start with [CONTRIBUTING.md](../CONTRIBUTING.md).

## How a plugin reaches a Mac

1. `.github/workflows/pull-request.yml` checks a pull request, with no secret in reach, and a person reads it.
2. After the merge `publish.yml` waits for an approval. Then it builds everything, signs the list and puts it on the branch `published`.
3. The website serves that branch from its root: `index.json`, `index.json.sig`, `delegation.json`, `bundles/`, `pictures/`, `layouts/` and `themes/`. Its pages are made from `catalogue.json`. Strangers wrote the texts in there, so the website escapes them, whatever the checker let through.
4. Every Mac reads the list once a day, and whenever somebody opens the gallery.

`node tools/gallery/build.mjs --out <folder>` makes the same files on your own computer, without a signature.

## Who vouches for whom

| Key | Where it is | What it signs |
|---|---|---|
| Two root keys, one of them the spare | Offline, each with two backups | The word for a delegated key |
| Delegated key, good for 30 days | The environment `gallery` on GitHub | `index.json` |

The app knows the public halves of the root keys, so a new delegated key needs no update of the app. If a root key is lost, the spare takes its place. If one got out, only an update of the app that no longer names it helps.

## Set it up, once

Make the keys on a computer that is offline and has Node. The keys go beside this repository, here called `kit`, and never into it:

```sh
node kit/tools/gallery/keys.mjs root root-1.json
node kit/tools/gallery/keys.mjs root root-2.json
node kit/tools/gallery/keys.mjs delegate root-1.json signing.json
```

Each file holds a private key. Only the public half is printed.

1. Put the two public root keys into `rootKeys` in [gallery.json](gallery.json) and into the app, as `RootKeys.gallery`, the same two in both. Without them the app accepts no list at all.
2. In the settings of the repository, make the environment `gallery`. Give it a required reviewer, allow only the branch `main`, and add the secret `GALLERY_KEY` with the whole text of `signing.json`. Then delete that file.
3. Protect `main`: changes come by pull request only, with one approval, with the checks `check` and `app` passed, and with the branch up to date before merging. Two pull requests that are each right can be wrong together, and then no list can be built.
4. Under Actions, let workflows of everybody from outside wait for approval. Under Security, switch on private vulnerability reporting, which [SECURITY.md](../SECURITY.md) points to.

5. After the first release of the app, fill in `app` in [gallery.json](gallery.json): `url` is where the released app is, an `https` address that ends in `.dmg` or `.zip`, and `team` the ten letters and digits of the team that signs it. From then on every changed plugin runs in that app before anybody can merge it. Until then the job `app` says that nobody has run the plugin.
6. When the website has its own repository, let this one tell it about each new list. In the environment `gallery`, add the variable `WEBSITE` with the name of that repository, as in `owner/name`, and the secret `WEBSITE_TOKEN`: a fine-grained token for that repository only, with "Actions: Read and write" and nothing more. Without them the website looks for a new list once a day.

## Keep it going

- **Every week:** approve the run that starts on Monday. A list is good for 14 days. When less than five are left, the daily run of the website fails, so GitHub writes to you. After that nobody can install or update until there is a new one, though what is installed goes on.
- **Every month:** make a new delegated key with `keys.mjs delegate`, and replace the secret. The run warns you ten days before the old one ends.
- **If the delegated key got out:** replace it the same way. The old one stays good until its date, but it is of use only to somebody who also controls the website.

## Review

The checker says what a program can see. The second half of [the template](../.github/pull_request_template.md) is for a person. Two things come before everything else, and then the pictures:

- A pull request that changes `.github`, `tools` or `schema` changes who guards the gate. Read those lines first, and approve its workflow only then.
- The checker plays every recipe, and the job `app` runs JavaScript plugins in the released app. A plugin that shows something else than its samples claim is refused. If one of them says `not run`, or that nobody has run it, try the plugin in the app yourself.

**Look at the pictures.** Nobody uploads any: the store draws them from the samples. The summary of the run says under "The store will show" what stands on each. To open the real store page, get the pull request, here number 12, into a folder beside this repository:

```sh
git -C kit fetch origin pull/12/head
git -C kit worktree add ../pr FETCH_HEAD
```

Then this, in the folder of the website, builds the store with it and serves it on your Mac only. The tools of the pull request run too, so read its changes in `tools` first:

```sh
node build.mjs --kit <folder> && node ../cloud/dev/server.ts --accounts off --port 8788 --web dist
```

`<folder>` is where `pr` is. The page is `http://localhost:8788/gallery/<id of the plugin>`, and Control-C ends it.

## Block a plugin

Add a line to [blocked.json](blocked.json), merge it and approve the run:

```json
[{ "id": "mallory.free-money", "versions": "*", "action": "disable", "reason": "Sent settings to a host that it did not name" }]
```

`versions` can also be a list, `"1.0.0, 1.0.1"`. With a `sha256` in place of the `id`, one bundle is blocked whatever it calls itself. An `id` or `versions` that could match nothing stops the build. Within a day every Mac switches the plugin off and shows your reason, and the website no longer lists it.

## The kill list

This is another list, for when a new macOS breaks something in the app itself. It can only switch things off:

```json
{ "serial": 2, "issued_at": "2026-12-23T09:00:00Z", "rules": [{ "flag": "builtin.now_playing.adapter", "os_min": "27.4", "os_max": "*", "action": "disable", "note": "Does not work on macOS 27.4 yet" }] }
```

The app's maintainers sign it with a tool and a key of their own, never on GitHub, and the website serves it as `/flags/v1.json` with `/flags/v1.json.sig`. `serial` goes up each time, and [the schema](../schema/kill-list.schema.json) has every field. `"flag": "plugin.<id>"` switches off one plugin, which is the quick way when nobody can approve a new gallery.
