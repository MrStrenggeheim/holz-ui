# Choose one Save-button treatment

The sample workbench has three editors. Each uses a different style for Save.

## Compare the controls

Run `holz demo ./workbench`, enter that directory, and run `holz review`.
Choose the Save group and preview the clay treatment across its three usages.

![Original and proposed treatments for Save notebook, Save diagram, and Save template](save-comparison.png)

[View the full review screen](review.webp)

## Set the scope

Include the three current usages and future instances of the same role.
Confirm the impact and save the decision to the project.

## Apply and verify

Run `holz check --visual`.
The diagram and template buttons still use different treatments, so the check reports their locations.
Update their shared treatment, then run the check again.
Once all three match, the check passes.

## Retrieve the decision

Run `holz context "save"` to find the approved treatment in a fresh session.
Open `holz gallery` to inspect saved decisions and reference screens.
