# Centoria — Project Learnings

## Team

Group 1 — Yufeng Chi, Jingyi Wang, Azad Jagtap, and Jingo Tu

## Original goal and what we achieved

We wanted people to guide a robot through a short timed course in their browser and save their best runs. We built the course, the results screen, and the policy browser we planned. Your best run is saved in the same browser. The project also grew into a place to explore. Now you can explore a two-floor apartment at your own pace and see how the robot handles everyday things, like walking around furniture or getting back up after a fall. [Original proposal](PROPOSAL.md)

## What Centoria does

You can move the robot with the keyboard or click a spot on the floor and watch it walk there. It can get up after a fall, sit in certain chairs, and stand back up. You can also switch to a character that follows the robot’s movements. We built the site in React and used MuJoCo and ONNX Runtime to run the simulation in the browser.

If you want a challenge, try the **Lounge run**. Visit three checkpoints in order and sit on the sofa to finish. The results screen shows your time and how it compares with your best. We use `localStorage` to keep your best and last ten runs.

A robot policy tells a robot how to move. The **How it works** page shows examples of those movements and lets you browse models from other creators through the Hugging Face Hub Models API. You can see who published each model and open its page on Hugging Face. [Hugging Face Hub API documentation](https://huggingface.co/docs/hub/en/api)

In the **Asset Library**, you can preview furniture in 3D, save pieces you like, and export your list as JSON. We use `localStorage` so your list is still there when you reopen the site in the same browser.

## What we learned

- **Show what’s happening while the scene loads.** After clicking Play, we sometimes got stuck looking at an aerial map. We added a progress message, a way back to the landing page, and a button to skip the aerial view once the room is ready. We also download several parts of the scene at once and load the lower tower exterior only when you open Building view.
- **Test what happens when you let go of the keys.** The robot takes small steps when it stands still to keep from drifting. We tried to reduce those steps. One version took fewer steps at the starting point. In a sideways stop test, it drifted about 39 cm after we let go of the keys, up from 12 cm. We kept the original behavior because it stopped closer to where we expected.
