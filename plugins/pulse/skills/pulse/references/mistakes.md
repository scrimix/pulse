# Mistakes an LLM makes in a model

A clean run does not mean the model is right. Pulse finds where a model contradicts itself; a made-up system can be perfectly consistent. All of these ran without a finding, with every constraint doing its job, and were wrong. A person who knows the domain saw each in seconds.

## A field that exists only so a constraint can be written
`Patient.reactsTo`: what the patient really reacts to. Nobody has that data.
**Ask:** who wrote this down, where, and when? No answer: the field goes.

## Adding a receiver to silence a finding
```
Doctor -> SickNoteWritten(AnnNote, 5) -> Ann, Employer, Insurance     // wrong
Doctor -> OpenSickLeave(AnnLeave, 1, 5) -> HealthInsuranceFund        // the others look it up there
```
"Nobody told X about it" is a question about the real world: how does X find out? Often X looks it up in a shared register, or somebody else tells X.
**Ask:** would this person really contact that person, and through what?

## Talking to a module because it is the only one of its kind
```
FamilyDoctor -> Refer(Ben, "an uneven heartbeat") -> Ben, Specialist              // wrong
FamilyDoctor -> WriteReferral(BenReferral) -> HealthInformationSystem             // Ben then finds a specialist
```
The model has one `Specialist`; the world has hundreds, and the doctor does not choose one.
**Ask:** which one, who chooses it, and how do they find it? That search is often the hard part.

## What somebody says, written as a fact
```
Ben -> HasIllness(Ben, Asthma) -> FamilyDoctor                                    // wrong
Ben -> AskForVisit(BenFirstVisit, "short of breath, had asthma as a child") -> FamilyDoctor
FamilyDoctor -> TellSuspicion(BenAsthma, Asthma) -> Ben                           // what the doctor thinks
```
There are three things here: what is true, what somebody says, and what somebody concludes. A model usually holds only the last two.
**Ask:** whose words are these, and could they be wrong? Give each its own place. A conclusion nobody is sure of yet needs a status: suspected, confirmed, ruled out.

## Two messages for one fact
`HasIllness` for saying it and `SendReport` for writing it, with the same fields.
**Ask:** does anybody act differently on the two? A comment that defends a design is a sign the design is wrong.

## Starting in the middle
Records, accounts and carts that simply exist.
**Ask:** how did this come to exist, how is it corrected, and how does it end?

## An invented process
An insurance that pays every day, because "insurance pays sick leave" sounds right.
**Do:** pick one real system, read its own instructions for the people who use it, and name the sources in `history.md`. Those instructions also list the real failures. Simplify by leaving things out and saying so, never by making something up.

## Many small examples instead of one real case
Four patients, eleven scenarios, one point each. Every one looks fine, and none shows how the parts meet.
**Do:** follow one case from its first contact to its last payment, through every module, with more than one thing going wrong on the way.

## Two systems merged into one module
A health insurance fund that also keeps the prescriptions, because both are "national".
**Ask:** are these separate systems in reality? If you merge them anyway, list it as an assumption.

## A module or a field that nothing depends on
A specialist who writes a diagnosis nobody reads.
**Ask:** what goes differently without it? Nothing: remove it. Or, more often, its real job was given to somebody else by mistake.

## The special case instead of the common one
A hospital ward with antibiotics, when the domain is mostly prescriptions and sick leave.
**Ask:** what happens here a thousand times a day? Start there.

## Keep the mistakes
When a person corrects a model, add it to the model's `history.md`: the wrong lines, what was wrong, the person's words, the fix. Do not quietly overwrite it.
