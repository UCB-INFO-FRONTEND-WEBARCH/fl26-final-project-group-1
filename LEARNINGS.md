# Centoria — Project Learnings

**Course:** INFO 253A, Fall 2026

**Team:** Group 1

**Members:** Azad Jagtap, Jingo Tu, Jingyi Wang, Yufeng Chi

**Reflection date:** November 29, 2026

## Original goal and outcome

Our [proposal](PROPOSAL.md) described a React robotics playground inspired by the
MicroDuck simulator. Visitors would guide a robot through a short challenge,
inspect real robotics policies, and save completion times and personal bests.
The purpose was to make learned robot control accessible without installing a
robotics development environment.

We built the interactive playground, timed challenge, results screen, saved run
history, and policy explorer. The project grew from
a gray-box room with a Unitree G1 into a furnished, two-floor apartment with
Berkeley Lite Pro, physical furniture interactions, and an optional character
display. That expansion gave us more opportunities to explore simulation and
front-end design. We then connected the scored challenge to the same navigation
and sitting interactions, rather than building a separate demonstration.

| Proposed goal | Delivered outcome |
| --- | --- |
| Control a robot in an interactive course | Manual and automatic navigation, sitting, standing, fall recovery, and an experimental stair route in a furnished apartment |
| Explore policies through an external API | A React policy explorer that retrieves public model metadata from Hugging Face |
| Persist user-created data | Personal bests and recent challenge runs, saved furniture selections with JSON export, and theme preference in `localStorage` |
| Show challenge results and personal bests | Timed courses with ordered checkpoints, fall penalties, a finish-seat condition, results, and a best-run comparison |

The result combines a scored challenge with free exploration. An important
lesson was to protect the smallest complete user journey before expanding the
world around it. Course logic, physical completion checks, 3D markers, and the
React results interface were developed as separate changes and then integrated.

## What the application does

The [live application](https://ucb-info-frontend-webarch.github.io/fl26-final-project-group-1/)
has three main experiences:

- **Playground:** Enter through a day- or night-themed satellite arrival sequence.
  Walk with WASD, look around with the mouse or Q/E, cycle camera views with V,
  and expand the minimap with M. Click open floor to request a route, or drag the
  map's robot marker to teleport. Press F near supported chairs or sofas to sit
  and press it again to stand. The default map is the Hephaestus Tower apartment
  and mezzanine. Character mode displays the robot's simulated joint motion on
  an avatar while the robot continues to supply physics and contacts.
  The Challenge button starts an ordered checkpoint course that finishes in a
  supported seat and shows results against the saved personal best.
- **How it works:** Explore the control loop, elevation sensing, training,
  navigation, and recovery through interactive diagrams and recorded 3D motion.
  Playback starts paused, stops outside the viewport, and supports reduced motion.
- **Asset library:** Search and filter 36,447 IKEA article models, inspect one
  model at a time in 3D, save selections, and export their metadata. Saving an
  asset does not insert it into the fixed playground scene.

React manages pages, controls, loading states, and telemetry. Three.js renders
the world. MuJoCo and ONNX Runtime run physics and policy inference in a browser
worker. Five supplied Fluctlight policies control walking, stairs, two get-up
directions, and sitting/standing; our application integrates them through a
state machine. We do not train policies in the website.

## External API and persistence

The policy explorer on **How it works → Browse policies** calls the public
[Hugging Face Hub Models API](https://huggingface.co/docs/hub/en/api), using
`GET https://huggingface.co/api/models`. It started as a single humanoid
reinforcement-learning search. It now builds the query from the visitor's
choices. A search box and topic chips set `search`, a toggle between
reinforcement learning and robotics sets `filter`, and a menu sets `sort` to
downloads, likes, or last update. **Load more** follows the cursor in the
response's `Link` header. Cards show the model name, publisher, update date,
downloads, likes, library, and links to the model card and file list. The
implementation is in [policy_explorer.jsx](src/policy_explorer.jsx) and
[policy_explorer_data.js](src/policy_explorer_data.js). These results are for
exploration; selecting a model does not replace the playground's bundled
policies.

The request runs without an API key. We handle loading, empty results, failed
responses, a ten-second timeout, and retry. Effect cleanup cancels an outstanding
request when the component unmounts or the query changes. This taught us to treat
the request's lifecycle as part of the interface, not just display the successful
JSON response.

The IKEA dataset and character also load from external hosts, but those are file
downloads, separate from the model-metadata API integration. Keeping that
distinction clear helped us describe what the application actually uses.

The challenge stores each course's personal best and last ten results under
`centoria.challenge.v1`. The clock uses simulation time, so pausing does not add
to a run. The score adds five seconds per fall. Reset or teleport aborts the run;
the results screen shows time, falls, distance, and checkpoint splits.

The asset library persists the user's saved article IDs under the existing
`roboplay-ikea-selection` key. We retained that key after renaming the project to
Centoria so existing selections would survive. The library validates stored IDs
and handles unreadable or unavailable storage. JSON export provides a portable
copy. Theme preference uses `centoria-theme`. The policy explorer stores the last
search, category, and sort under `centoria.policy-explorer.v1`. The same key caches
each Hub response for one hour, keeping at most 20, so a revisit shows results at
once. If Hugging Face cannot be reached, the explorer shows the saved results with
the time they were saved. These choices are local to the browser; there is no account
or cross-device synchronization.

## What we learned

### Keep React state separate from continuous simulation

Physics, inference, rendering, and interface updates run at different rates.
Sending every simulation change through React would make the interface do work
that does not help the user. We keep simulation in a worker and update scene
transforms through the rendering engine. React receives telemetry at 4 Hz. A
reused pose buffer and one outstanding worker frame prevent stale frames from
accumulating when rendering falls behind.

This separation also makes cleanup important: stop work in hidden tabs, abort
obsolete requests, and release a model viewer's GPU resources when it closes.

### Measure the expensive work before optimizing

Early versions were laggy because detailed meshes, extra rendering passes,
terrain rays, and unnecessary redraws all added cost. We learned to inspect draw
calls, submitted triangles, CPU frame time, and simulation real-time factor
separately. A smooth camera alone does not prove that physics is keeping up.

We introduced simplified render meshes, shared geometry, instanced plants, Fast
and Quality settings, and spatial grouping for physics queries. When the
expanded map covers the scene, background 3D rendering now stops. In the recorded
1280 × 720 sample, redraws fell from 60 per second to zero while physics remained
near real time. These are bounded measurements, not promises for every device;
[PERFORMANCE.md](docs/PERFORMANCE.md) records the conditions and limitations.

### Loading is a user flow

The first arrival sequence looked polished only after assets had loaded. On a
cold connection, users could wait without useful feedback. We changed the order:
preload the first aerial level on the landing page, reveal it quickly after Play,
and load the remaining scene during the first stop. Downloads overlap, and the
lower tower facade is deferred until needed. Required resources can hold the
first stop rather than letting the camera enter an incomplete room. Retry and
exit remain available when loading fails. We also learned to reveal night lights
with their map and version asset requests to avoid stale deployment caches.

### Stored data and late responses are inputs too

The policy explorer upgrade showed that browser storage can fail. Our first
version read `window.localStorage` in a default parameter. When a browser blocks
site data, merely reading that property throws `SecurityError`. That crashed the
whole How it works page, which the original explorer, without storage, never did.
A corrupt cache entry could crash it as well. We now resolve storage inside a
`try`, re-validate cached models and paging links before use, and fall back to
defaults. A unit test covers each case.

Requests can also finish in the wrong order. If the visitor changes the sort while
**Load more** is running, the late page belongs to the old query. Each new query
aborts the previous request, and a page is appended only if its query is still
current. A review before merging found the storage crash. We had tested the
storage methods failing, but not the property itself throwing.

### Visual geometry and physical geometry must agree

A sofa can look correct yet have an unsuitable seat height or collider. Earlier
seating alignment caused a visible position jump, and waiting too long to switch
from standing-up to walking could leave the robot stuck or falling. We measured
the policy's roughly 32–37 cm seat range, selected compatible chairs, and scaled
the KIVIK sofas uniformly to 80%. Rendering, contacts, navigation, and camera
obstacles use the same furniture placement. The robot now walks into position;
standing transfers back to walking after grounded stability checks.

We learned to test the whole interaction: approach, sit, remain seated, stand,
idle, and walk clear. A screenshot of the seated pose misses most failure cases.
The dimensions and checks are documented in [SEATING.md](docs/SEATING.md).

An attempted reduction in idle stepping worsened measured sideways stopping
drift, so we kept the original hold behavior. Less visible movement did not mean
better control. We learned to test stopping and idle behavior as well as walking.

Floor and wall flickering was a different geometry problem: nearly coincident
finishes competed in the depth buffer. We corrected finish depth ordering and
wide-camera depth precision without moving collision surfaces. An initial
depth-bias approach hid a thin rug in wide views, so we revised it and added a
regression check. A rendering fix must preserve nearby layers as well as remove
the original artifact.

### A planned route does not guarantee physical completion

Theta* can find an open route across the map, but the walking policy must still
execute it. The shipped stairs policy stalls on climbs and can fall at the
Hephaestus landing. We keep those routes experimental and provide explicit
teleport and reset controls. The default apartment has no elevator; elevator
regressions belong to the earlier demo fixture. This taught us to separate path
validity, controller behavior, and actual arrival when reporting functionality.

### Test integration contracts and review small changes

We used Node tests, seeded MuJoCo/ONNX regressions, production builds, and browser
checks together. Replay fixtures compare observations, terrain maps, and actions
with the upstream runtime; full-scene checks exercise contacts and policy
transitions. Visual checks catch issues such as camera clipping and flickering
that numerical tests alone cannot establish.

The challenge regression drives the real MuJoCo/ONNX simulation through every
checkpoint and then sits in the finish seat in each map. This checks the complete
task rather than just proving that the planner can find its route.

Reviewable PRs helped isolate changes to assets, navigation, cameras, loading,
and styling. `dev` is the integration and Pages deployment branch; PRs build and
test before integration. We learned to check the deployed site as well as local
development, including repository-base paths, external-host CORS, and cached
resources. Large IKEA assets stay outside Git and Pages at a pinned Hugging Face
revision. Source provenance and asset permissions remain separate from the
application's code license.

## Remaining work

The challenge loop is integrated. Further work includes more courses and broader
device and browser coverage. Stair ascent needs a better evaluated policy and
full-scene regression checks.
Character proportions can still cause foot sliding or surface intersections,
and get-ups need free space. All reported robot results are from simulation;
we have not validated these policies on hardware.

This reflection follows the [course's Part III requirements](https://github.com/UCB-INFO-FRONTEND-WEBARCH/group-project-253a-template/blob/main/README.md#part-iii---write-about-your-learnings).
Further implementation details are in the [README](README.md),
[policy integration](docs/POLICY.md), and [deployment guide](docs/DEPLOYMENT.md).
