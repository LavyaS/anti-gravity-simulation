"""
Simulation Manager
==================
Orchestrates the physics engine and AI stabilizer to run
the anti-gravity simulation.

Responsibilities:
  - Object lifecycle management (add/remove)
  - Gravity configuration
  - Simulation step execution
  - State serialization for API
"""

import random
from physics_engine import PhysicsObject, PhysicsEngine
from ai_stabilizer import AIStabilizer


# Color palette for objects
OBJECT_COLORS = [
    "#00d4ff",  # Cyan
    "#ff6b6b",  # Coral
    "#ffd93d",  # Gold
    "#6bcb77",  # Green
    "#a855f7",  # Purple
    "#ff8fab",  # Pink
    "#38bdf8",  # Sky
    "#fb923c",  # Orange
]


class SimulationManager:
    """
    Central simulation coordinator.

    Manages:
      - Dictionary of PhysicsObject instances
      - Gravity level (configurable -20 to +20)
      - AI stabilization toggle
      - Simulation time tracking
    """

    GRAVITY_MIN = -20.0
    GRAVITY_MAX = 20.0
    DEFAULT_GRAVITY = 9.81  # Positive = downward on screen

    def __init__(self):
        self.objects = {}              # id → PhysicsObject
        self.physics = PhysicsEngine()
        self.ai = AIStabilizer()
        self.gravity_level = self.DEFAULT_GRAVITY
        self.ai_enabled = False
        self.simulation_time = 0.0
        self.step_count = 0

    def add_object(self, mass: float, x: float, y: float,
                   radius: float = 20.0) -> dict:
        """
        Add a new physics object to the simulation.

        Args:
            mass: Object mass in kg
            x, y: Initial position
            radius: Visual radius

        Returns:
            Dict representation of the created object
        """
        color = OBJECT_COLORS[len(self.objects) % len(OBJECT_COLORS)]
        obj = PhysicsObject(mass, x, y, radius=radius, color=color)
        self.objects[obj.id] = obj
        return obj.to_dict()

    def remove_object(self, obj_id: str) -> bool:
        """Remove an object by ID. Returns True if found and removed."""
        if obj_id in self.objects:
            obj = self.objects[obj_id]
            if obj.is_stabilized:
                self.ai.unregister_object(obj_id)
            del self.objects[obj_id]
            return True
        return False

    def set_gravity(self, level: float):
        """
        Set the gravity level.

        The gravity_level controls the Y-axis gravitational acceleration:
          - Positive values → objects fall downward (normal gravity)
          - Zero → weightlessness (zero gravity)
          - Negative values → objects rise upward (inverted gravity)

        Clamped to [GRAVITY_MIN, GRAVITY_MAX] range.
        """
        self.gravity_level = max(self.GRAVITY_MIN,
                                 min(self.GRAVITY_MAX, level))

    def toggle_ai(self, enabled: bool, obj_id: str = None,
                  target_x: float = None, target_y: float = None):
        """
        Toggle AI stabilization.

        If obj_id is provided, toggle AI for specific object.
        Otherwise, toggle global AI.

        When enabling for a specific object:
          - Sets the target position (defaults to current position)
          - Registers PID controllers
        """
        self.ai_enabled = enabled

        if obj_id and obj_id in self.objects:
            obj = self.objects[obj_id]
            obj.is_stabilized = enabled

            if enabled:
                # Default target = current position if not specified
                tx = target_x if target_x is not None else obj.position[0]
                ty = target_y if target_y is not None else obj.position[1]
                obj.target_position = (tx, ty)
                self.ai.register_object(obj_id)
            else:
                obj.target_position = None
                self.ai.unregister_object(obj_id)

    def step(self, dt: float = 0.016) -> dict:
        """
        Execute one simulation step.

        Algorithm:
          1. For each object:
             a. Apply gravitational force: F_g = m * g
             b. If AI stabilization is active for this object:
                - Compute PID correction force
                - Apply correction force
             c. Update physics (Euler integration)
          2. Increment simulation time
          3. Return full state snapshot

        Args:
            dt: Time step in seconds (default ~60 FPS)

        Returns:
            State dict with all object data
        """
        for obj_id, obj in self.objects.items():
            # Step 1a: Apply gravity
            self.physics.apply_gravity(obj, self.gravity_level)

            # Step 1b: AI stabilization
            if self.ai_enabled and obj.is_stabilized and obj.target_position:
                correction = self.ai.stabilize(
                    obj,
                    obj.target_position[0],
                    obj.target_position[1],
                    dt
                )
                self.physics.apply_force(obj, correction)

            # Step 1c: Physics update
            self.physics.update(obj, dt)

        # Step 2: Update time
        self.simulation_time += dt
        self.step_count += 1

        # Step 3: Return state
        return self.get_state()

    def get_state(self) -> dict:
        """
        Get complete simulation state for frontend rendering.

        Returns:
            JSON-serializable dict with simulation metadata and object states
        """
        return {
            "simulation_time": round(self.simulation_time, 3),
            "step_count": self.step_count,
            "gravity_level": self.gravity_level,
            "ai_enabled": self.ai_enabled,
            "object_count": len(self.objects),
            "objects": [obj.to_dict() for obj in self.objects.values()],
            "bounds": {
                "width": self.physics.BOUNDS_X[1],
                "height": self.physics.BOUNDS_Y[1]
            }
        }

    def get_telemetry(self, obj_id: str) -> dict:
        """Get AI telemetry/decision log for a specific object."""
        if obj_id not in self.objects:
            return {"error": "Object not found"}

        obj = self.objects[obj_id]
        return {
            "object_id": obj_id,
            "is_stabilized": obj.is_stabilized,
            "target_position": (
                {"x": obj.target_position[0], "y": obj.target_position[1]}
                if obj.target_position else None
            ),
            "current_position": {"x": obj.position[0], "y": obj.position[1]},
            "current_velocity": {"x": obj.velocity[0], "y": obj.velocity[1]},
            "ai_decisions": self.ai.get_telemetry(obj_id)
        }
