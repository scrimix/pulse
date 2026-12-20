# Family doctor: how the design evolved

Sketches 1 to 4 were written by an LLM on 2026-12-14 and corrected by the designer the same day. The first three ran clean: no static findings, every test green, every failure caught by the constraint written for it. (The fourth was replaced before its findings were sorted out.) All were still a wrong description of healthcare. The wrong versions are kept here on purpose, with what fixed them.

## Sketch 1: a hospital, with a field no system has

```
entity Patient {
  // The truth, whether or not anybody in the hospital knows it.
  reactsTo: list DrugGroup;
}
constraint NothingTheyReactTo {
  formula { forall d in Dose: d.status == Given => not (d.prescription.drug.group in d.prescription.patient.reactsTo) }
}
```

**Wrong:** no system holds what a patient's body "really" reacts to; real ones hold a record, written by somebody. The field was there to make the constraint easy to write. And a hospital stay was chosen over the common case: a prescription and sick leave.

**Designer:** "wtf is reactsTo", "I want something more common like prescriptions and sickness leave".

**Fix:** only what somebody wrote down or did. Today's constraint compares what the pharmacy sold.

## Sketch 2: two messages for one fact

```
// Said to somebody, not written down.
message HasIllness { patient: id Patient; illness: Illness; }
message SendReport { patient: id Patient; illness: Illness; }
```

**Wrong:** the second message was added to silence a finding (the record was kept `from` a message the doctor never heard), and the comment then explained it away.

**Designer:** "what the fuck is this".

**Fix:** one message, whoever says it. Patients also had records without ever joining a doctor's list, and a wrong line could not be corrected. Now a patient joins, and a wrong line is crossed out and stays readable.

The run did find one gap here: the specialist saw patients nobody had sent. That became `Refer`.

## Sketch 3: a doctor who tells everybody

```
Doctor -> Prescribe(AnnParacetamol) -> Ann, Pharmacy
Doctor -> SickNoteWritten(AnnNote, 5) -> Ann, Employer, Insurance
Pharmacy -> HandOut(AnnParacetamol) -> Ann, Doctor
```

**Wrong:** no doctor writes to an employer and an insurance, or knows which pharmacy a patient will go to. The receivers were added one by one because the run said "nobody told Ann about it". The finding was right that somebody had to tell Ann; adding a receiver was the cheapest way to make it stop.

**Designer:** "are you sure doctor sends 3 messages to everyone!?? doesnt sound like real doctor to me".

**Fix:** one national register. The doctor writes into it once, and the others look things up there.

## Sketch 4: the right shape, from memory

A sick leave that is opened, extended and closed, and an absence the patient registers in the employer's own system: both from the designer. The rest was still made up: an insurance that pays every day, a patient who applies for it, a pharmacist who refuses.

**Designer:** "Can you start writing real examples and not too simplified abstract garbage", "We simplify while keeping it real".

**Fix:** pick one real system, read how it works, then leave things out.

## Sketch 5: as it works in Estonia (for review)

From the sources:
- A doctor sends a digital prescription to the prescription centre, and any pharmacy finds it by the patient's id. An interaction check linked to the centre warns the doctor.
- A doctor opens a sick leave at the Health Insurance Fund. The employer is notified the day after it opens and the day after the closed one arrives, and can look it up.
- Days 1 to 3 are unpaid, the employer pays days 4 to 8, the fund pays from day 9, after the employer has added the wage.
- The fund recommends that an employer has rules of its own for how employees report illness and return.
- The fund asks doctors to extend at the fund: an extension only in the doctor's own software does not reach the employer.

Changed after review: the fund also kept the prescriptions. They are separate systems, and the sources only said that prescriptions go to a "prescription centre"; putting it inside the fund was a guess that was not listed as one. Now `PrescriptionCentre` keeps prescriptions and warns, and `HealthInsuranceFund` keeps sick leaves and pays.

**Designer:** "is it really called healthinsurancefund ??", "the fund pays the leave. Those are separate systems".

Then the specialist: it stood in every picture, acted only in Dan's story, and wrote a `Diagnosis` nobody read.

**Designer:** "there is specialist that does nothing!??"

**Fix:** `Diagnosis` is gone. The specialist puts Ben on warfarin (an assumption: a family doctor may start it too), and the family doctor has not been told when the back hurts. Only now does the warning matter: before, the doctor was warned about a drug they had prescribed themselves.

Then the scenarios: four files with eleven small scenarios, each with its own patient and one point to make.

**Designer:** "make a more complex one example rather than 5 different ones".

**Fix:** one case. Ben's heart problem runs for three weeks through the family doctor, the specialist, both registers, the pharmacy and the employer. Separate examples had hidden how the parts meet: the same visit extends the sick leave and prescribes the ibuprofen, and the specialist's answer comes two days too late for it.

Then the referral, which the doctor sent straight to the one specialist in the model:

```
FamilyDoctor -> Refer(Ben, "an uneven heartbeat") -> Ben, Specialist
```

**Designer:** "what "refer" means?", "The referal is to a specialist, but not a specific one. Then you have to find it somehow (either wait in line or get sign up for a paid visit)".

**Wrong:** finding a specialist is the hard part for a patient, and the message skipped it. The model had one module called `Specialist`, so the doctor could simply talk to it. It is sketch 3's mistake again.

**Fix:** `Referral` names a specialty and lies in the Health Information System. Ben looks in the Digital Registry, takes a place in the queue, then finds a paid visit sooner and gives the place back. The specialist answers the referral in the system, not to the family doctor.

Then what Ben says about himself:

```
Ben -> HasIllness(Ben, Asthma) -> FamilyDoctor
RecordEntry BenAsthma { record: BenRecord; illness: Asthma; toldBy: "Ben"; }
```

**Designer:** "You mix two different facts. the world fact and what ben tells the doctor. There might be necessary a visit sign up or something with the complaint".

**Wrong:** the message stated an illness as a fact, in a doctor's terms, and it went into the record as one. `toldBy` was there to patch that.

**Fix:** Ben signs up for a visit with a complaint in plain words, and only doctors write a `Diagnosis`.

The first version of that had the family doctor diagnose asthma on day 1, and refer Ben to a cardiologist in the next line.

**Designer:** "I'm not sure family doctor can give a diagnosis either".

**Wrong:** family doctors do diagnose most illnesses, but a doctor who asks a specialist is not sure yet.

**Fix:** a diagnosis starts as `Suspected`. The family doctor writes down two, asks the specialist which it is, and confirms one and rules out the other when the answer is read.

Then who makes each record. The stories created things just before the message that named them, with nobody behind them:

```
new Prescription BenWarfarin { patient: Ben; drug: Warfarin; }
Specialist -> Prescribe(BenWarfarin) -> PrescriptionCentre
```

**Wrong:** Ben asked for a visit by naming a visit record he cannot have, and the doctor sent a prescription that only the Prescription Centre keeps.

**Fix:** the message says what is wanted, and whoever keeps the record makes it: `Prescribe(BenReferral.patient, Warfarin)`, then `new Prescription BenWarfarin by PrescriptionCentre from Prescribe;`. Three gaps showed at once: the specialist never opened the referral to see who the patient is, the family doctor extended a sick leave it had no way to look up, and the pharmacy sold drugs it could not see.

What the case shows:
- Day 14: the Prescription Centre knows of the warfarin before the family doctor does, and its warning stops the ibuprofen.
- Day 16: the answer to the referral is in the system, but the family doctor opens it on day 21.
- Day 17: the same ibuprofen, bought without a prescription, passes no check at all.
- Day 18: the employer knows Ben is back at work; the sick leave runs to day 21. Both lists are right about what they were told, nobody compares them, and the fund pays three days too many.

The tests also leave out a line at a time: an extension that never reaches the fund (a warning in the fund's own material), and an employer who forgets the wage.

Assumptions not found in the sources, to check:
- That a family doctor gives a time on the same day, and keeps the complaint from the sign-up with the visit.
- That a private clinic opens the same referral and answers it in the same system.
- That the family doctor is not notified of an answer. An older news article says doctors had to look for it themselves.
- That one referral can hold a place in the queue while a second visit is booked with it; how long a referral is valid.
- The numbers: day 75 for the queue, and 120 euros for the paid visit (the 20 euro fee is the official maximum).
- What the employer can state when somebody came back before the sick leave ended. A guide for doctors mentions a mark for "worked during the sick leave".
- That a family doctor can look up the sick leaves at the fund, and not only their own.
- That a pharmacist selling ibuprofen does not look at the patient's other prescriptions.
- How a patient joins a doctor's list, and how a correction in a record looks.
- "Within 30 days" is counted by the fund from the employer's data; here it is counted from the end of the sick leave.

Left out on purpose: an extension is on paper a second certificate that follows the first, for at most 30 days each.

Sources: [digital referral](https://tervisekassa.ee/en/people/health-care-services/digital-referral), [seeing a specialist (Estonian)](https://www.terviseportaal.ee/arstiabi/eriarstiabi), [visit fees](https://tervisekassa.ee/en/people/service-fees-and-co-payments), [paid times in the registry (Estonian)](https://www.err.ee/1609439759/digiregistratuur-suunab-patsienti-tasulist-arstiaega-valima), [sickness benefit](https://tervisekassa.ee/en/people/benefits-provided-health-insurance-fund/sickness-benefit), [what the employer does](https://tervisekassa.ee/en/employers/benefit-temporary-incapacity-work/transfer-data-certificate-incapacity-work), [digital prescription](https://www.haigekassa.ee/en/people/digital-prescription), [interaction check](https://tervisekassa.ee/en/node/166395/clinical-decision-supports/drug-interaction-decision-support), [questions from family doctors, 2026 (Estonian)](https://tervisekassa.ee/sites/default/files/26.02.2026_perearstide_infotunni_kusimuste_vastused_tvl-ide_kohta.docx).

## Under copies and ids (2026-12-18)

Moved to the rules of sprint 4 without changing the design: confirming a visit, extending or closing a sick leave and the other changes are now `change` lines, and `reads:` is gone. Before, the doctor, the specialist and the pharmacy looked things up in the national registers; now nobody tells them, and the run says so (pinned in `test/domains.test.ts`):
- the family doctor names Ben's sick leave, and reads the specialist's answer in the referral;
- the specialist names the referral, and reads which patient it is for;
- the pharmacy names ibuprofen;
- the employer reads how many days it pays from the fund's sick leave.

In Estonia these are looked up in the health information system and the fund's portal. Whether that is a request and its answer, or a copy that is sent, is for the designer.

## Sketch 6: a register answers when asked (2026-12-20, for review)

**Fix for the list above:** whoever looks something up asks for it by the patient, and gets a copy (`AskForReferral`, `AskForPrescriptions`). The fund tells the doctor which sick leave it has opened, and sends the employer the sick leave itself. The employer counts its days from that.

Reading the sources for this showed more that was wrong:

- **The overpaid days.** The model said that nobody can compare the two lists. But the form in which the employer states the wage also has "no right to benefit: worked during the sick leave, from, until" ([guide for employers, 2025](https://tervisekassa.ee/sites/default/files/TVH/tvl_taiendamise_juhend_tooandjale_02.07.25.pdf), 2 and 2.4). The sketch had listed this as an open question. **Fix:** `AddEmployerData` has `workedFrom`. The employer fills it in, and the fund pays 10 days. Left empty, it pays 13 (in the tests): nobody else knows.
- **The employer and the extension.** The employer is also told the day after an open sick leave is changed (the same guide, 4). So on day 18 the employer knows both that the sick leave runs to day 21 and that Ben is back. **Fix:** `SickLeaveExtended`.
- **Two visits with one referral.** Since 2019 one referral books one visit ([ERR](https://www.err.ee/968401/valedate-nappude-aeg-tervishoius-saab-labi)). **Fix:** Ben gives up his place in the queue before he books the paid visit.

Knowledge blocks now say what they know of others:
- What is dangerous together was a field of `Drug`, known to everybody who knows drugs. Now it is an `Interaction`, and only the Prescription Centre has them.
- `Illness` and `Specialty` are blocks of their own. Before, the Health Information System knew the family doctor's records because of the first, and the clinics' free times because of the second.

A `Benefit` is made when it is paid. Until then it was an empty record from day 1.

Assumptions not found in the sources, to check:
- That a specialist finds the referral by the patient's id code. For prescriptions the sources say so.
- That the family doctor is not told when the answer to an ordinary referral is there. For e-consultations it is sent to the doctor through the Health Information System.
- That meloxicam needs a prescription in Estonia. It does in Poland and Croatia; no Estonian page was found that says it.
- That the rule of one visit for one referral still holds, and that it counts for a paid visit.

### Corrected: a painkiller that needs a prescription

Until now Ben bought ibuprofen on day 17 without a prescription, and nothing compared it with the warfarin. That was the main thing that went wrong in the case.

**Designer:** there are drugs that need a prescription, and without a document and a prescription they are not sold; if ibuprofen needs none, why pick it?

**Wrong:** the LLM had picked the one kind of drug that goes around the whole system of prescriptions, to have something fail. It even added a module, `MedicinesAgency`, so that the pharmacy would know of it.

**Fix:** the painkiller is meloxicam, which needs a prescription and is dangerous with warfarin ([product summary, Estonian](https://www.kliinik.ee/static/ravimid/SPC/SPC_1140680.pdf)). The second purchase and the module are gone. `SoldOnPrescription` says that nothing that needs a prescription is sold without a valid one. The system works here: the Prescription Centre warns, and the doctor withdraws the prescription. Nothing goes wrong in the case any more; what can go wrong is in the tests.

What it shows: the warning to the doctor is the only thing between Ben and both drugs. If the doctor does not heed it, the prescription stays valid and the pharmacy sells the drug (in the tests).

**The sale keeps its prescription** (2026-12-20). The rule that a drug needing a prescription is sold only on one was checked at the moment of the sale, by a trick: a purchase has no status. A pharmacy writes down which prescription it sold on, and now the purchase does too. The rule holds at any time, and also catches two sales on one prescription. It no longer catches a sale on a withdrawn one.
