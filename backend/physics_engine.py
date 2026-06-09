"""
Physics Engine Module
=====================
Implements Newtonian mechanics with configurable gravity for anti-gravity simulation.

Core Formulas:
  - Force:        F = m * a
  - Acceleration: a = F_net / m  (Newton's 2nd Law)
  - Velocity:     v(t+dt) = v(t) + a * dt  (Euler Integration)
  - Position:     x(t+dt) = x(t) + v * dt  (Euler Integration)
  - Gravity:      F_gravity = m * g_vector
"""

import numpy as np
import uuid


class PhysicsObject:
    """
    Represents a physical object in the simulation.

    Attributes:
        id (str):                Unique identifier
        mass (float):            Mass in kg (must be > 0)
        position (np.array):     [x, y] position in pixels
        velocity (np.array):     [vx, vy] velocity in px/s
        acceleration (np.array): [ax, ay] acceleration in px/s²
        forces (list):           Accumulated forces for this frame
        radius (float):          Visual radius in pixels
        color (str):             Hex color for rendering
        is_stabilized (bool):    Whether AI stabilization is active
        target_position (tuple): Target position for stabilization
    """

    def __init__(self, mass: float, x: float, y: float,
                 radius: float = 20.0, color: str = "#00d4ff"):
        if mass <= 0:
            raise ValueError("Mass must be positive")

        self.id = str(uuid.uuid4())[:8]
        self.mass = mass
        self.position = np.array([x, y], dtype=float)
        self.velocity = np.array([0.0, 0.0])
        self.acceleration = np.array([0.0, 0.0])
        self.forces = []
        self.radius = radius
        self.color = color
        self.is_stabilized = False
        self.target_position = None

    def add_force(self, force_vector):
        """Add a force (Fx, Fy) to be applied this frame."""
        self.forces.append(np.array(force_vector, dtype=float))

    def net_force(self):
        """Calculate net force as sum of all applied forces."""
        if not self.forces:
            return np.array([0.0, 0.0])
        return np.sum(self.forces, axis=0)

    def clear_forces(self):
        """Clear all accumulated forces after physics step."""
        self.forces = []

    def kinetic_energy(self):
        """KE = 0.5 * m * v²"""
        speed = np.linalg.norm(self.velocity)
        return 0.5 * self.mass * speed ** 2

    def momentum(self):
        """p = m * v"""
        return self.mass * self.velocity

    def to_dict(self):
        """Serialize to JSON-compatible dict."""
        return {
            "id": self.id,
            "mass": self.mass,
            "position": {"x": self.position[0], "y": self.position[1]},
            "velocity": {"x": self.velocity[0], "y": self.velocity[1]},
            "acceleration": {"x": self.acceleration[0], "y": self.acceleration[1]},
            "net_force": {
                "x": self.net_force()[0],
                "y": self.net_force()[1]
            },
            "radius": self.radius,
            "color": self.color,
            "kinetic_energy": self.kinetic_energy(),
            "is_stabilized": self.is_stabilized,
            "target_position": (
                {"x": self.target_position[0], "y": self.target_position[1]}
                if self.target_position is not None else None
            ),
        }


class PhysicsEngine:
    """
    Core physics engine using Euler integration.

    Handles:
      - Gravitational force application
      - External force application
      - Velocity and position updates
      - Boundary collisions with damping
    """

    # Simulation boundaries (pixels)
    BOUNDS_X = (0, 800)
    BOUNDS_Y = (0, 600)
    DAMPING = 0.7       # Coefficient of restitution for wall bounces
    AIR_RESISTANCE = 0.995  # Slight drag to prevent infinite acceleration

    def apply_gravity(self, obj: PhysicsObject, gravity_level: float):
        """
        Apply gravitational force to an object.

        Step-by-step:
          1. Gravity acts downward on screen → positive Y direction
          2. F_gravity = mass * gravity_level (in Y direction)
          3. X-component of gravity is 0

        Args:
            obj: The physics object
            gravity_level: Gravity in px/s² (positive = down, negative = up/inverted)
        """
        # F = m * g (only in Y-axis)
        gravity_force = np.array([0.0, obj.mass * gravity_level])
        obj.add_force(gravity_force)

    def apply_force(self, obj: PhysicsObject, force_vector):
        """Apply an arbitrary external force to an object."""
        obj.add_force(force_vector)

    def update(self, obj: PhysicsObject, dt: float):
        """
        Update object physics using Euler integration.

        Step-by-step:
          1. Calculate net force: F_net = Σ(all forces)
          2. Calculate acceleration: a = F_net / m  (Newton's 2nd Law)
          3. Update velocity: v_new = v_old + a * dt
          4. Apply air resistance: v_new *= damping_coefficient
          5. Update position: x_new = x_old + v_new * dt
          6. Handle boundary collisions
          7. Clear forces for the next frame

        Args:
            obj: The physics object to update
            dt: Time step in seconds
        """
        # Step 1: Net force
        f_net = obj.net_force()

        # Step 2: Acceleration (Newton's 2nd Law: a = F/m)
        obj.acceleration = f_net / obj.mass

        # Step 3: Velocity update (Euler integration: v += a * dt)
        obj.velocity += obj.acceleration * dt

        # Step 4: Air resistance
        obj.velocity *= self.AIR_RESISTANCE

        # Step 5: Position update (Euler integration: x += v * dt)
        obj.position += obj.velocity * dt

        # Step 6: Boundary collision detection and response
        self._handle_boundaries(obj)

        # Step 7: Clear forces for next frame
        obj.clear_forces()

    def _handle_boundaries(self, obj: PhysicsObject):
        """
        Reflect velocity on boundary collision with energy loss.

        When an object hits a wall:
          1. Clamp position to within bounds
          2. Reverse velocity component (reflection)
          3. Multiply by damping factor (energy loss)
        """
        r = obj.radius

        # Left wall
        if obj.position[0] - r < self.BOUNDS_X[0]:
            obj.position[0] = self.BOUNDS_X[0] + r
            obj.velocity[0] = abs(obj.velocity[0]) * self.DAMPING

        # Right wall
        if obj.position[0] + r > self.BOUNDS_X[1]:
            obj.position[0] = self.BOUNDS_X[1] - r
            obj.velocity[0] = -abs(obj.velocity[0]) * self.DAMPING

        # Top wall
        if obj.position[1] - r < self.BOUNDS_Y[0]:
            obj.position[1] = self.BOUNDS_Y[0] + r
            obj.velocity[1] = abs(obj.velocity[1]) * self.DAMPING

        # Bottom wall
        if obj.position[1] + r > self.BOUNDS_Y[1]:
            obj.position[1] = self.BOUNDS_Y[1] - r
            obj.velocity[1] = -abs(obj.velocity[1]) * self.DAMPING
