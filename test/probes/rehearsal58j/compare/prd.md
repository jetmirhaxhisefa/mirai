---
id: handover-prd
type: prd
template: prd@v1
track: standard
owner: mirai-product-manager
created: "2026-12-24"
---
# Hand a task over to somebody else

The requirements of six tickets, used to compare two ways of building them. Both get the same text.

## Functional requirements

### Capabilities

- FR-1: A person can offer one of their own open tasks to one other person, by e-mail address.
  - AC-FR-1.1: Given an open task of yours, when you offer it to somebody who has an account, then the offer waits and the task stays yours.
  - AC-FR-1.2: Given an address nobody has, when you offer a task to it, then you are told so and nothing is stored.
- FR-2: The person a task was offered to can accept it, and the task is theirs from then on.
  - AC-FR-2.1: Given a waiting offer to you, when you accept it, then the task is in your list and no longer in the other person's.
- FR-3: The person a task was offered to can decline it.
  - AC-FR-3.1: Given a waiting offer to you, when you decline it, then the task stays with its owner.
- FR-4: The owner can take a waiting offer back, and an offer ends by itself after seven days.
  - AC-FR-4.1: Given a waiting offer of yours, when you take it back, then it can't be accepted any more.
  - AC-FR-4.2: Given a waiting offer is seven days old, when somebody tries to accept it, then it is settled already.
- FR-5: The owner of a task can read each offer it ever had.
  - AC-FR-5.1: Given a task that was offered twice, when its owner opens its history, then both offers are there, the newest first.

### Failures

- FR-6: If a person answers, takes back or reads an offer that isn't theirs to answer, take back or read, then the app must refuse it and change nothing.
  - AC-FR-6.1: Given an offer between two other people, when you accept it, then you are refused and nothing changes.
