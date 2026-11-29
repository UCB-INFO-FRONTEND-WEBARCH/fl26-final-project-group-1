# Qual demo: "Take a rest"

`take-a-rest.mp4` is a concept video of a three-level control stack on Lite Pro in the
Hephaestus apartment. The user says "Take a rest." The robot walks to a sofa, turns
around, and sits down.

| Level | In this video | Input → output |
| --- | --- | --- |
| S2 · task planner | Scripted | User prompt → three sub-task labels |
| S1 · trajectory generator | Scripted | Sub-task label → route or pose trajectory |
| S0 · motion tracker | Learned Fluctlight walk and sit policies in MuJoCo | Pose targets → joint setpoints at 50 Hz |

S2 and S1 are scripted, not trained models. The video does not say this on screen. S0 is
the unchanged Fluctlight walk and sit policies. The robot's motion is the physical simulation, with no
pose corrections.

## Take

- Seed: 6
- Code: commit `66414bc` on `demo/qual-take-a-rest`
- Duration: 16.133 s (484 frames), 1920×1080, 30 fps, H.264 (`libx264 -crf 18 -pix_fmt yuv420p
  -movflags +faststart`), no audio. The length follows the simulation: the take ends 1.0 s
  after the camera reaches the front view.
- Start: on the lounge rug at (1.6, 1.85) m, 1.1 m beside the staging point and 1.4 m from
  the sofa's front edge, facing along the sofa (sideways to it)
- On screen: from 0.8 s, the prompt panel at the bottom right (the prompt and S2's three
  sub-tasks); S1's dashed route and plan ghost in the scene. The top center is clear for the
  deck's slide title.
- Takes: in Node, 12 of 12 screened seeds (1–12) sat without a fall, at 13.46–13.76 s. Seed 6
  sits cleanly (0.4 cm off the seat's center line) and is kept. The recorded take did not fall.

## Final shot

Frame numbers count from 0.

- Camera arrival: frame 454 (15.133 s). The camera holds still on frames 454–483 (1.0 s), and
  the video ends after frame 483.
- Robot bounding box in the last frame (483), from the projected robot meshes, in pixels from
  the top left of the 1920×1080 frame: x0 = 329.1, y0 = 148.1, x1 = 708.9, y1 = 957.6
  (379.8 × 809.5 px, center x = 519.0).
- Camera: at (1.069, 0.840, 0.629) m, 0.25 m above the seat surface. It faces the robot square
  on and looks down by 0.05 rad (2.9°), with a 44° vertical field of view. The robot fills 75% of
  the frame height and is centered 27% of the width from the left.

## What happens

1. 0–0.8 s: the robot steps in place, with no overlay. The walk policy steps at a zero command
   (the feet lift 1–3.5 cm), and the playground's idle hold (`Simulation.idle_command`) keeps
   it in place: it moves 7.5 cm before the hand-off.
2. 0.8 s: the prompt panel appears. 0.9–1.7 s: the prompt types out.
3. 1.8–2.55 s: S2 lists the sub-tasks. At 2.80 s it hands sub-task 1 down
   (`Simulation.request_sit('sofa_north')`).
4. Sub-task 1, walk to the sofa (2.8–5.3 s): S1 plans a Theta* route to a staging point
   85 cm in front of the sofa (dashed line, ghost at the staging pose). The walk policy
   follows it at 0.4 m/s.
5. Sub-task 2, turn around (5.3–11.8 s): S1 sets a pose target with the robot's back to the
   seat (ghost). The walk policy turns in place and backs up to it.
6. Sub-task 3, sit down (11.8–13.6 s): S1 plays the sit-down clip placed on the seat. The
   ghost leads the robot by 25 frames (0.5 s). The sit policy tracks the clip.
7. The robot is seated at 13.62 s. From frame 409 (13.633 s), the camera moves, easing in and
   out, from the 3/4 view to the front view, and arrives at frame 454. It holds still until the
   video ends at 16.133 s.

The highlighted sub-task follows the simulation's phases (`route`, `align`, `sit_down`,
`seated`), not a clock.

## Reproduce

The run is deterministic for a seed: the same seed gives the same motion in Node and in
the browser.

```bash
npm install
npm run dev                                   # in another terminal
node scripts/demo_rest_takes.js 1 12          # screen seeds headless: falls, sit depth, foot slip
node scripts/record_demo_rest.js --seed 6     # writes demo/qual/take-a-rest.mp4; prints the arrival frame and robot box
```

The recorder needs Google Chrome (set `CHROME` for another path) and ffmpeg. It steps
the page one video frame at a time, so the result does not depend on the machine's speed.
To watch the demo live, open `http://127.0.0.1:5173/?demo=rest&seed=6`.

## Notes

- The start is 1.1 m from the staging point, so the robot sits about 13.6 s in. Lining up and
  sitting down take about 8 s, and the sit flow (`seat.js`) is unchanged.
- The start is on the lounge rug. The walk policy is blind and trips on the rug's 3 cm
  edge: a start off the rug fell in all 24 screened seeds.
- The route speed of 0.4 m/s is in the range of the playground's speed slider. The
  policies and the sit controller are unchanged.
- The demo is available on `main` and `dev` through the opt-in `?demo=rest` URL.
  The default URL opens the regular playground with its challenge interface.
