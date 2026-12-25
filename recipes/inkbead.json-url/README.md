# Any JSON URL

Shows one value from any address that answers with JSON: a number or a short text.

## What you see

- **The widget:** the value under your own label, and on the larger size a chart of the last hour when it is a number.
- **A card in the notch** with the same value, if you switch it on.

## What to enter

For `https://api.example.com/v1/stats?range=day`:

- **Host:** `api.example.com`
- **Path:** `v1/stats?range=day`
- **Path to the value:** where it is in the answer, starting with `$`. The table below shows how.
- **Label:** the word above the value.
- **Authorization header:** only if the address needs one, such as `Bearer` followed by your token. It stays in your Mac's Keychain.

| The answer | Path to the value |
|---|---|
| `{"count": 7}` | `$.count` |
| `{"data": [{"count": 7}]}` | `$.data[0].count` |
| `{"data": [{"id": "a", "count": 7}]}`, the one called a | `$.data[?@.id == 'a'].count` |
| `{"open": ["x", "y"]}`, how many | `$.open.length()` |

If the widget says that nothing was found, open the address in a browser and compare.

## What it contacts

Only the host you enter, about every minute while the value is in the notch or Home was open lately, and more slowly otherwise.
