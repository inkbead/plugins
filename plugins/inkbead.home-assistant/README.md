# Home Assistant

One entity of your Home Assistant as a widget, with a switch if it has one, and a card while it is in a state you choose.

## What you see

- **The widget "Entity"** with the entity's name and state, such as "21.5 °C" or "On".
- **A button** for lights, switches, fans, toggle helpers, blinds and media players. What Home Assistant knows as a lock, an alarm, a door, a garage door or a gate gets none, so nothing that keeps the house shut is one press away. A garage door that is set up as a plain switch does count as a switch.
- **A card**, if you ask for one, for as long as the entity is in the state you name. A washing machine that is "on" is a good use.

## What to enter

- **Address:** host and port without `http://`, such as `homeassistant.local:8123`.
- **Use https:** switch it on if your Home Assistant has a certificate. Without it the token crosses your network unprotected.
- **Long-lived access token:** Home Assistant → your profile → Security → Long-lived access tokens → Create token.
- **Entity:** its ID, such as `light.kitchen`. Home Assistant → Settings → Devices and services → Entities.
- **Show a card while it is:** optional. The state as Home Assistant stores it, such as `on`, `playing` or `not_home`. A door or motion sensor is `on` or `off`, even where Home Assistant shows Open or Detected.

macOS may ask whether the app is allowed to find devices on your network. It has to be, or the plugin cannot reach Home Assistant.

For a second entity, use Home Assistant's own groups or templates to combine them.

## What it contacts

Only the address you typed, about every 30 seconds, and when you press the button. The token stays in your Mac's Keychain and is sent to that address only.

Not an official Home Assistant product. Not made or approved by its makers.
