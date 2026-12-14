# Medication: how the design evolved

## Sketch 1, rebuilt

The first version of this model was wrong about the domain: the pharmacist's check was judged when the order arrived (a language limitation the scenarios were bent around), the bedside check was reported as a knowledge violation, an error (the nurse's own EHR list was declared as the doctors'), and there was no check at ordering. It was rebuilt from how hospitals work, and the language changed instead (items 3, 4 and 6 of the language backlog in `docs/design.md`).

## What the runs found

`LateAllergy`: an allergy is reported while amoxicillin waits in the pharmacist's queue; it is coded in the EHR and crosses the interface in 60 s; the pharmacist verifies on the profile as it is then and rejects; doxycycline is given. Clean. `InterfaceDown`: the pharmacist verifies on a stale profile (a decision on drift), the bedside check on the EHR's list holds the dose: safe, but no step asks for another drug (a hole: no constraint says a held dose leads to a review). `FreeTextAllergy`: the allergy is a free-text note, which no check can match, and the allergen is given. `NotesReviewed` (sketch 2): the interface carries notes, an unreviewed note stops verification, and the doctor codes the allergy before reordering; without that coding step every later order was rejected too.
