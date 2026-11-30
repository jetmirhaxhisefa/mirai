# Feature map checklist

For you, before you approve it (unit 49), and for the verifier after a ticket that adds or changes
a screen. Each line is a yes / no question about `.mirai/context/feature-map.md`. The lint has
already checked that each handle and route is in the code. These need judgement.

- Does every screen the journeys name have a row, with the same name?
- Did the ticket's new or changed screen get its row updated in the same change?
- Is each handle the way a test should find the part: a role and its accessible name first, a
  test ID only where the text changes?
- Is each accessible name what a person sees or hears, not an internal name?
- Is the route the one a person opens, with its changing parts written <like-this>?
- Is a row left for a screen the code no longer has?
- Is each screen's purpose what it's for, in a person's words?
- Are the journeys the ones that lose users or money when they break, each with its screens in
  the order a person goes through them?
- Does the login say how a test logs in, naming variables and never a password?
