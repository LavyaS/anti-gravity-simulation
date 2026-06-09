"""
AI Stabilization Module
========================
Uses a PID (Proportional-Integral-Derivative) controller combined with
rule-based emergency corrections to stabilize objects at target positions.

How the AI Makes Decisions:
  1. PROPORTIONAL: Corrects based on current error (how far from target)
     → Large error = large correction force
  2. INTEGRAL: Corrects accumulated past errors (drift over time)
     → Persistent offset = increasing correction force
  3. DERIVATIVE: Dampens based on rate of change of error (velocity)
     → Fast approach = braking force to prevent overshoot

Rule-Based Overrides:
  - If velocity exceeds threshold → emergency damping (prevent runaway)
  - If position is near boundary → push toward center
  - If object is very close to target → reduce gains to avoid jitter

Decision Log:
  Every stabilization action is logged with the reasoning for each force,
  enabling full explainability of the AI system.
"""

import numpy as np
from collections import deque


class PIDController:
    """
    PID Controller for a single axis.

    Transfer Function:
      u(t) = Kp * e(t) + Ki * ∫e(t)dt + Kd * de(t)/dt

    Where:
      e(t) = target - current  (error)
      u(t) = control output (correction force)
    """

    def __init__(self, kp: float = 2.0, ki: float = 0.1, kd: float = 1.5,
                 integral_limit: float = 500.0):
        self.kp = kp     # Proportional gain
        self.ki = ki     # Integral gain
        self.kd = kd     # Derivative gain
        self.integral = 0.0
        self.previous_error = 0.0
        self.integral_limit = integral_limit  # Anti-windup limit

    def compute(self, target: float, current: float, dt: float) -> float:
        """
        Compute PID correction.

        Step-by-step:
          1. Calculate error: e = target - current
          2. Proportional term: P = Kp * e
          3. Integral term: I = Ki * Σ(e * dt)  (clamped to prevent windup)
          4. Derivative term: D = Kd * (e - prev_e) / dt
          5. Output: u = P + I + D

        Args:
            target: Desired position
            current: Current position
            dt: Time step

        Returns:
            Correction force magnitude for this axis
        """
        if dt <= 0:
            return 0.0

        # Step 1: Error
        error = target - current

        # Step 2: Proportional term
        p_term = self.kp * error

        # Step 3: Integral term (with anti-windup clamping)
        self.integral += error * dt
        self.integral = np.clip(self.integral, -self.integral_limit, self.integral_limit)
        i_term = self.ki * self.integral

        # Step 4: Derivative term
        d_term = self.kd * (error - self.previous_error) / dt

        # Step 5: Total output
        output = p_term + i_term + d_term

        # Save state for next iteration
        self.previous_error = error

        return output

    def reset(self):
        """Reset PID state."""
        self.integral = 0.0
        self.previous_error = 0.0


class AIStabilizer:
    """
    AI module that uses PID controllers and rule-based logic
    to stabilize objects at target positions.

    Each stabilized object gets:
      - Two PID controllers (X-axis and Y-axis)
      - A decision log explaining every force applied

    Rule-Based Overrides:
      1. VELOCITY CAP: If speed > 300 px/s, apply strong damping force
      2. BOUNDARY GUARD: If within 50px of boundary, push toward center
      3. PRECISION MODE: If within 5px of target, reduce gains to avoid jitter
    """

    VELOCITY_THRESHOLD = 300.0    # px/s — trigger emergency damping
    BOUNDARY_MARGIN = 50.0         # px — trigger boundary guard
    PRECISION_RADIUS = 5.0         # px — trigger precision mode
    EMERGENCY_DAMPING = 0.3        # Emergency damping multiplier
    MAX_FORCE = 2000.0             # Maximum correction force magnitude

    def __init__(self):
        # Store PID controllers per object: {obj_id: (pid_x, pid_y)}
        self.controllers = {}
        # Decision log per object: {obj_id: deque of decision entries}
        self.decision_logs = {}

    def register_object(self, obj_id: str):
        """Create PID controllers for a new object."""
        self.controllers[obj_id] = (
            PIDController(kp=2.5, ki=0.15, kd=1.8),
            PIDController(kp=2.5, ki=0.15, kd=1.8),
        )
        self.decision_logs[obj_id] = deque(maxlen=50)

    def unregister_object(self, obj_id: str):
        """Remove controllers for an object."""
        self.controllers.pop(obj_id, None)
        self.decision_logs.pop(obj_id, None)

    def stabilize(self, obj, target_x: float, target_y: float,
                  dt: float) -> np.ndarray:
        """
        Compute stabilization force for an object.

        Algorithm:
          1. Get or create PID controllers for this object
          2. Compute PID output for X and Y axes
          3. Apply rule-based overrides:
             a. Emergency velocity damping
             b. Boundary avoidance
             c. Precision mode near target
          4. Clamp total force to MAX_FORCE
          5. Log the decision with reasoning

        Args:
            obj: PhysicsObject to stabilize
            target_x: Target X position
            target_y: Target Y position
            dt: Time step

        Returns:
            np.array([fx, fy]) — correction force vector
        """
        obj_id = obj.id

        # Step 1: Ensure controllers exist
        if obj_id not in self.controllers:
            self.register_object(obj_id)

        pid_x, pid_y = self.controllers[obj_id]
        decisions = []

        # Step 2: PID computation
        fx = pid_x.compute(target_x, obj.position[0], dt)
        fy = pid_y.compute(target_y, obj.position[1], dt)
        decisions.append(f"PID: fx={fx:.1f}, fy={fy:.1f}")

        # Scale forces by mass for consistent behavior across different masses
        fx *= obj.mass
        fy *= obj.mass

        # Step 3a: Emergency velocity damping
        speed = np.linalg.norm(obj.velocity)
        if speed > self.VELOCITY_THRESHOLD:
            damping_force = -obj.velocity * obj.mass * self.EMERGENCY_DAMPING
            fx += damping_force[0]
            fy += damping_force[1]
            decisions.append(
                f"EMERGENCY DAMP: speed={speed:.0f}px/s > {self.VELOCITY_THRESHOLD}, "
                f"applying damping={damping_force[0]:.1f},{damping_force[1]:.1f}"
            )

        # Step 3b: Boundary avoidance
        if obj.position[0] < self.BOUNDARY_MARGIN:
            push = (self.BOUNDARY_MARGIN - obj.position[0]) * 2.0 * obj.mass
            fx += push
            decisions.append(f"BOUNDARY GUARD: push right {push:.1f}N")
        elif obj.position[0] > 800 - self.BOUNDARY_MARGIN:
            push = (800 - self.BOUNDARY_MARGIN - obj.position[0]) * 2.0 * obj.mass
            fx += push
            decisions.append(f"BOUNDARY GUARD: push left {push:.1f}N")

        if obj.position[1] < self.BOUNDARY_MARGIN:
            push = (self.BOUNDARY_MARGIN - obj.position[1]) * 2.0 * obj.mass
            fy += push
            decisions.append(f"BOUNDARY GUARD: push down {push:.1f}N")
        elif obj.position[1] > 600 - self.BOUNDARY_MARGIN:
            push = (600 - self.BOUNDARY_MARGIN - obj.position[1]) * 2.0 * obj.mass
            fy += push
            decisions.append(f"BOUNDARY GUARD: push up {push:.1f}N")

        # Step 3c: Precision mode
        dist_to_target = np.sqrt(
            (obj.position[0] - target_x) ** 2 +
            (obj.position[1] - target_y) ** 2
        )
        if dist_to_target < self.PRECISION_RADIUS:
            fx *= 0.3
            fy *= 0.3
            # Also dampen velocity to reduce jitter
            fx -= obj.velocity[0] * obj.mass * 0.5
            fy -= obj.velocity[1] * obj.mass * 0.5
            decisions.append(
                f"PRECISION MODE: dist={dist_to_target:.1f}px, reducing force & damping velocity"
            )

        # Step 4: Clamp force
        force = np.array([fx, fy])
        magnitude = np.linalg.norm(force)
        if magnitude > self.MAX_FORCE:
            force = force / magnitude * self.MAX_FORCE
            decisions.append(f"FORCE CLAMPED: {magnitude:.0f}N → {self.MAX_FORCE}N")

        # Step 5: Log decision
        error_x = target_x - obj.position[0]
        error_y = target_y - obj.position[1]
        log_entry = {
            "error": {"x": round(error_x, 2), "y": round(error_y, 2)},
            "velocity": {"x": round(obj.velocity[0], 2), "y": round(obj.velocity[1], 2)},
            "correction_force": {"x": round(force[0], 2), "y": round(force[1], 2)},
            "decisions": decisions,
        }
        self.decision_logs[obj_id].append(log_entry)

        return force

    def get_telemetry(self, obj_id: str, count: int = 10) -> list:
        """Get recent AI decision logs for an object."""
        if obj_id not in self.decision_logs:
            return []
        logs = list(self.decision_logs[obj_id])
        return logs[-count:]
