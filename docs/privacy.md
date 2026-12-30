# Privacy

You run the server, so you are responsible for the data on it. This page says what the software does, to help you write your own notice and
meet your own rules. It is not legal advice.

## What is recorded

| What | Why | Who can see it |
| --- | --- | --- |
| Name, real or made up | Shown to the presenter with questions | Presenter, reports |
| Answers and questions, including changed ones | The point of the app | Presenter, reports. Slides show them without names |
| Time of each | Reports | Reports |
| IP address, source port, browser details | Investigating abuse | Incident log only |
| Random device ID | Lets a phone rejoin as the same person | Incident log only |

People are told this on the joining page, before they join, along with how long it is kept.

**Names being made up does not make answers anonymous.** The incident log links them to an IP address.

## Cookies

One cookie holds the random device ID, and one keeps the presenter's phone signed in. Both are needed for the app to work and last as long as a
session. There is no analytics, advertising or tracking.

## Where it goes

Nowhere but your server. The audience's pages load nothing from anyone else. The plug-in page inside PowerPoint loads `office.js` from Microsoft.
Links you add go wherever you point them.

## Deletion

- The whole session file is deleted `RETENTION_HOURS` after going live. The default is 72.
- **Clear test data** deletes everything people sent, straight away.
- **Keep for investigation** stops the deletion until a presenter releases it. Nothing reminds you, so check for these.

The app cannot delete copies it does not control. Look at:

- **exports** that presenters have downloaded
- **backups** and server snapshots that include the data volume
- **proxy logs**, which usually record IP addresses. The included Caddy setup keeps none
