# Service status

Watches the status page of a service you depend on, and tells you when it has trouble and when that is over.

## What you see

- **The widget:** the service and how it is, green while all is well, yellow for a small incident, red for a major one and blue for planned maintenance. The larger size also names the newest incident.
- **A card in the notch while there is trouble**, with the newest incident. It goes away by itself.
- **An alert** when trouble starts and when the service is back to normal.

## What to enter

- **Status page:** the host name only, as your browser shows it once the page is open, such as `www.githubstatus.com`, `www.cloudflarestatus.com` or `discordstatus.com`. It works with pages made with Atlassian Statuspage. To find out whether yours is one, add `/api/v2/status.json` to its address: text in curly brackets means yes.
- **Tell me about:** any trouble, only major trouble, or nothing. Some large services nearly always have a small incident open; choose major for those.

There is no key and no account.

## What it contacts

The status page you enter, about every 2 minutes while there is trouble or Home was open lately, and more slowly otherwise. An unchanged page is not sent again. While the screen is locked or off it asks only if its card is open, so an alert may wait until you are back.

Not made or approved by Atlassian, or by the service whose page you enter.
