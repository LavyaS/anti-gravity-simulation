# UML Diagrams — Anti-Gravity Simulation System

---

## 1. Use Case Diagram

```
┌────────────────────────────────────────────────────────┐
│                  Anti-Gravity Simulation                │
│                                                        │
│  ┌──────────────────────────────────────────────────┐  │
│  │                  «System»                        │  │
│  │                                                  │  │
│  │  (Add Object)          (View Dashboard)          │  │
│  │       │                      │                   │  │
│  │  (Remove Object)       (Inspect Object)          │  │
│  │       │                      │                   │  │
│  │  (Adjust Gravity)      (View AI Decisions)       │  │
│  │       │                      │                   │  │
│  │  (Toggle AI)           (Reset Simulation)        │  │
│  │       │                      │                   │  │
│  │  (Start/Pause Sim)     (Step Simulation)         │  │
│  │                                                  │  │
│  └──────────────────────────────────────────────────┘  │
│                         │                              │
│                    ┌────┴────┐                          │
│                    │  User   │                          │
│                    │ (Actor) │                          │
│                    └─────────┘                          │
└────────────────────────────────────────────────────────┘
```

### Use Case Descriptions

| Use Case | Description | Precondition | Postcondition |
|----------|-------------|--------------|---------------|
| Add Object | User adds a physics object with mass and radius | Simulation initialized | Object appears on canvas |
| Remove Object | User removes an object by clicking delete | Object exists | Object removed from simulation |
| Adjust Gravity | User moves slider to set gravity level (-20 to +20) | Simulation initialized | All objects respond to new gravity |
| Toggle AI | User enables/disables AI stabilization | Objects exist | AI starts/stops applying correction forces |
| Start/Pause Sim | User starts or pauses the simulation loop | Simulation initialized | Physics updates run/stop |
| Step Simulation | User advances simulation by one time step | Simulation paused | One physics tick computed |
| View Dashboard | User views real-time telemetry | Simulation running | Dashboard shows live data |
| Inspect Object | User clicks an object to see details | Objects exist | Selected object telemetry displayed |
| View AI Decisions | User views the AI decision log | AI enabled for object | Decision log shows PID + rules |
| Reset Simulation | User resets the entire simulation | Any state | Simulation returns to initial empty state |

---

## 2. Activity Diagram

```
┌─────────────────┐
│   User clicks   │
│   "Start Sim"   │
└────────┬────────┘
         ▼
┌─────────────────┐
│  Start Sim Loop │
│  (30 FPS timer) │
└────────┬────────┘
         ▼
┌──────────────────────────────────────────────────────────┐
│                    SIMULATION TICK                        │
│                                                          │
│  ┌──────────────────┐                                    │
│  │ For Each Object   │                                   │
│  └────────┬─────────┘                                    │
│           ▼                                              │
│  ┌──────────────────┐                                    │
│  │ Apply Gravity     │  F_gravity = m × g                │
│  │ Force to Object   │                                   │
│  └────────┬─────────┘                                    │
│           ▼                                              │
│  ┌──────────────────┐     ┌────────────────────────────┐ │
│  │ AI Enabled for    │─YES─▶ Compute PID Correction    │ │
│  │ this object?      │     │                            │ │
│  └────────┬─────────┘     │ 1. Calculate error          │ │
│           │ NO             │ 2. P = Kp × error           │ │
│           │                │ 3. I = Ki × Σ(error×dt)     │ │
│           │                │ 4. D = Kd × Δerror/dt       │ │
│           │                │ 5. Apply rule overrides      │ │
│           │                │ 6. Apply correction force    │ │
│           │                └──────────┬─────────────────┘ │
│           ▼                           ▼                   │
│  ┌──────────────────────────────────────┐                 │
│  │ Physics Engine Update (Euler)        │                 │
│  │                                      │                 │
│  │ 1. F_net = Σ all forces              │                 │
│  │ 2. a = F_net / mass                  │                 │
│  │ 3. v += a × dt                       │                 │
│  │ 4. v *= air_resistance               │                 │
│  │ 5. pos += v × dt                     │                 │
│  │ 6. Handle wall collisions            │                 │
│  │ 7. Clear forces                      │                 │
│  └────────┬─────────────────────────────┘                 │
│           ▼                                               │
│  ┌──────────────────┐                                     │
│  │ Return State JSON │                                    │
│  └────────┬─────────┘                                     │
└───────────┼───────────────────────────────────────────────┘
            ▼
   ┌──────────────────┐
   │ Render to Canvas  │
   │ Update Dashboard  │
   └──────────────────┘
```

---

## 3. Sequence Diagram

```
  Frontend (Browser)              Flask API                Simulation Manager         Physics Engine       AI Stabilizer
        │                            │                            │                        │                    │
        │──POST /api/objects─────────▶                            │                        │                    │
        │  {mass:1, x:400, y:300}    │                            │                        │                    │
        │                            │──add_object(1, 400, 300)──▶│                        │                    │
        │                            │                            │──new PhysicsObject()──▶│                    │
        │                            │                            │◀──object created────────│                    │
        │                            │◀──object dict──────────────│                        │                    │
        │◀──201 {id, position...}────│                            │                        │                    │
        │                            │                            │                        │                    │
        │──PUT /api/gravity──────────▶                            │                        │                    │
        │  {level: -9.81}           │                            │                        │                    │
        │                            │──set_gravity(-9.81)───────▶│                        │                    │
        │◀──200 {gravity_level}──────│                            │                        │                    │
        │                            │                            │                        │                    │
        │──PUT /api/ai───────────────▶                            │                        │                    │
        │  {enabled:true, id:"abc"}  │                            │                        │                    │
        │                            │──toggle_ai(true, "abc")───▶│                        │                    │
        │                            │                            │──register_object()────▶│                    │
        │                            │                            │                        │──create PIDs ──────▶
        │◀──200 {ai_enabled}─────────│                            │                        │                    │
        │                            │                            │                        │                    │
        │══POST /api/step (LOOP)═════▶                            │                        │                    │
        │  {dt: 0.016}              │                            │                        │                    │
        │                            │──step(0.016)──────────────▶│                        │                    │
        │                            │                            │──apply_gravity(obj)───▶│                    │
        │                            │                            │                        │──F=m*g             │
        │                            │                            │                        │                    │
        │                            │                            │──stabilize(obj)────────┼───────────────────▶│
        │                            │                            │                        │                    │──PID compute
        │                            │                            │                        │                    │──Rule checks
        │                            │                            │◀──correction force─────┼────────────────────│
        │                            │                            │                        │                    │
        │                            │                            │──update(obj, dt)──────▶│                    │
        │                            │                            │                        │──Euler integration │
        │                            │                            │                        │──Boundary check    │
        │                            │                            │◀──updated state────────│                    │
        │                            │◀──state JSON───────────────│                        │                    │
        │◀──200 {objects, time...}───│                            │                        │                    │
        │                            │                            │                        │                    │
        │──render(state)             │                            │                        │                    │
        │──updateDashboard()         │                            │                        │                    │
```

---

## 4. Class Diagram

```
┌─────────────────────────────────────────┐
│            PhysicsObject                │
├─────────────────────────────────────────┤
│ - id: str                               │
│ - mass: float                           │
│ - position: np.array[2]                 │
│ - velocity: np.array[2]                 │
│ - acceleration: np.array[2]             │
│ - forces: list[np.array]               │
│ - radius: float                         │
│ - color: str                            │
│ - is_stabilized: bool                   │
│ - target_position: tuple | None         │
├─────────────────────────────────────────┤
│ + add_force(force_vector): void         │
│ + net_force(): np.array                 │
│ + clear_forces(): void                  │
│ + kinetic_energy(): float               │
│ + momentum(): np.array                  │
│ + to_dict(): dict                       │
└─────────────────────────────────────────┘
                    │ uses
                    ▼
┌─────────────────────────────────────────┐
│            PhysicsEngine                │
├─────────────────────────────────────────┤
│ + BOUNDS_X: tuple = (0, 800)            │
│ + BOUNDS_Y: tuple = (0, 600)            │
│ + DAMPING: float = 0.7                  │
│ + AIR_RESISTANCE: float = 0.995         │
├─────────────────────────────────────────┤
│ + apply_gravity(obj, gravity): void     │
│ + apply_force(obj, force): void         │
│ + update(obj, dt): void                 │
│ - _handle_boundaries(obj): void         │
└─────────────────────────────────────────┘
                    │
                    │ used by
                    ▼
┌─────────────────────────────────────────┐
│          SimulationManager              │
├─────────────────────────────────────────┤
│ - objects: dict[str, PhysicsObject]     │
│ - physics: PhysicsEngine                │
│ - ai: AIStabilizer                      │
│ - gravity_level: float                  │
│ - ai_enabled: bool                      │
│ - simulation_time: float                │
│ - step_count: int                       │
├─────────────────────────────────────────┤
│ + add_object(mass, x, y): dict          │
│ + remove_object(id): bool               │
│ + set_gravity(level): void              │
│ + toggle_ai(enabled, ...): void         │
│ + step(dt): dict                        │
│ + get_state(): dict                     │
│ + get_telemetry(id): dict               │
└─────────────────────────────────────────┘
                    │ uses
                    ▼
┌─────────────────────────────────────────┐
│           PIDController                 │
├─────────────────────────────────────────┤
│ - kp: float = 2.0                       │
│ - ki: float = 0.1                       │
│ - kd: float = 1.5                       │
│ - integral: float                       │
│ - previous_error: float                 │
│ - integral_limit: float                 │
├─────────────────────────────────────────┤
│ + compute(target, current, dt): float   │
│ + reset(): void                         │
└─────────────────────────────────────────┘
                    │ used by
                    ▼
┌─────────────────────────────────────────┐
│           AIStabilizer                  │
├─────────────────────────────────────────┤
│ - controllers: dict[str, (PID, PID)]    │
│ - decision_logs: dict[str, deque]       │
│ + VELOCITY_THRESHOLD: 300.0             │
│ + BOUNDARY_MARGIN: 50.0                 │
│ + PRECISION_RADIUS: 5.0                 │
│ + MAX_FORCE: 2000.0                     │
├─────────────────────────────────────────┤
│ + register_object(id): void             │
│ + unregister_object(id): void           │
│ + stabilize(obj, tx, ty, dt): np.array  │
│ + get_telemetry(id, count): list        │
└─────────────────────────────────────────┘

Relationships:
  SimulationManager ──── 1:1 ───── PhysicsEngine
  SimulationManager ──── 1:1 ───── AIStabilizer
  SimulationManager ──── 1:* ───── PhysicsObject
  AIStabilizer      ──── 1:* ───── PIDController (2 per object: X, Y)
```

---

## 5. Component Diagram

```
┌───────────────────────────────────────────────────────────────┐
│                        «Browser»                              │
│  ┌──────────┐    ┌──────────┐    ┌──────────────────────────┐ │
│  │ index.html│    │ style.css│    │        app.js            │ │
│  │ (Structure│    │ (Theme,  │    │  - Canvas Renderer       │ │
│  │  Layout)  │    │  Layout) │    │  - API Client            │ │
│  │          │    │          │    │  - UI Controller         │ │
│  │          │    │          │    │  - Simulation Loop       │ │
│  └──────────┘    └──────────┘    └───────────┬──────────────┘ │
└──────────────────────────────────────────────┼────────────────┘
                                               │ HTTP/JSON
┌──────────────────────────────────────────────┼────────────────┐
│                     «Flask Server»           │                │
│  ┌──────────────────────────────┐            │                │
│  │         app.py               │◀───────────┘                │
│  │    (REST API Routes)         │                             │
│  └──────────┬───────────────────┘                             │
│             │                                                 │
│  ┌──────────▼───────────────────┐                             │
│  │     simulation.py            │                             │
│  │   (Simulation Manager)      │                             │
│  └──────┬──────────────┬────────┘                             │
│         │              │                                      │
│  ┌──────▼──────┐ ┌─────▼─────────┐                           │
│  │physics_engine│ │ai_stabilizer  │                           │
│  │  .py        │ │  .py          │                           │
│  │(Euler Integ)│ │(PID + Rules)  │                           │
│  └─────────────┘ └───────────────┘                           │
└───────────────────────────────────────────────────────────────┘
```
