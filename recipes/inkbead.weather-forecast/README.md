# Weather forecast

Temperature, rain and wind now and over the next two days, anywhere on Earth. In Celsius, millimetres and metres a second.

## What you see

- **The widget:** the temperature, the rain or snow of one hour in millimetres, the wind, and a line of the temperature over the next two days. The widest size adds the temperature 3, 6 and 12 hours later. A press opens the forecast on yr.no.
- **An alert and a card before rain or snow**, if you switch them on. They look about four hours ahead, and say when it begins. The card goes at the first look after it is over.

The numbers are those of the hour that the widget names, and stay until the next look, about three and a half hours later.

## What to enter

- **Name of the place:** only a label.
- **Latitude** and **Longitude:** on google.com/maps, right-click the place. The menu starts with these two numbers, and a click copies both, so keep only the one that the field asks for. Only two decimals are sent, which is about a kilometre.
- **Tell me before rain or snow:** off at first.

There is no key and no account.

## What it contacts

`api.met.no`, about every three and a half hours, with the coordinates you entered. MET Norway makes a new forecast every six hours for most of the world, and asks apps to wait at least half of that. That wait also holds when you start the app again. While the screen is locked or off it asks only if its card is open, so an alert may wait until you are back.

Data from [MET Norway](https://www.met.no/en), under the [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/) licence. The recipe rounds the numbers. It is not made or approved by MET Norway.
