"""
Flask API Server
=================
REST API endpoints for the Anti-Gravity Simulation System.

Endpoints:
  GET  /api/state           - Get current simulation state
  POST /api/step            - Advance simulation by one tick
  POST /api/objects         - Add a new object
  DELETE /api/objects/<id>  - Remove an object
  PUT  /api/gravity         - Set gravity level
  PUT  /api/ai              - Toggle AI stabilization
  GET  /api/telemetry/<id>  - Get AI decision log for object
"""

import os
from flask import Flask, jsonify, request, send_from_directory
from flask_cors import CORS
from simulation import SimulationManager

# Initialize Flask app
app = Flask(__name__, static_folder=None)
CORS(app)

# Create global simulation instance
sim = SimulationManager()

# ──────────────────────────────────────────────
# Serve Frontend
# ──────────────────────────────────────────────

FRONTEND_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                            '..', 'frontend')


@app.route('/')
def serve_index():
    return send_from_directory(FRONTEND_DIR, 'index.html')


@app.route('/<path:filename>')
def serve_static(filename):
    return send_from_directory(FRONTEND_DIR, filename)


# ──────────────────────────────────────────────
# API Endpoints
# ──────────────────────────────────────────────

@app.route('/api/state', methods=['GET'])
def get_state():
    """Get the current simulation state (all objects, gravity, time)."""
    return jsonify(sim.get_state())


@app.route('/api/step', methods=['POST'])
def simulation_step():
    """
    Advance the simulation by one time step.

    Request body (optional):
      { "dt": 0.016 }  — time step in seconds (default 16ms ≈ 60 FPS)

    Returns:
      Updated simulation state
    """
    data = request.get_json(silent=True) or {}
    dt = data.get('dt', 0.016)
    dt = max(0.001, min(0.1, float(dt)))  # Clamp to safe range
    state = sim.step(dt)
    return jsonify(state)


@app.route('/api/objects', methods=['POST'])
def add_object():
    """
    Add a new physics object to the simulation.

    Request body:
      {
        "mass": 1.0,      — Mass in kg (0.1 to 100)
        "x": 400,         — X position in pixels
        "y": 300,         — Y position in pixels
        "radius": 20      — Visual radius (optional)
      }

    Returns:
      Created object data
    """
    data = request.get_json()
    if not data:
        return jsonify({"error": "JSON body required"}), 400

    mass = float(data.get('mass', 1.0))
    x = float(data.get('x', 400))
    y = float(data.get('y', 300))
    radius = float(data.get('radius', 20))

    # Validate
    mass = max(0.1, min(100.0, mass))
    x = max(0, min(800, x))
    y = max(0, min(600, y))
    radius = max(5, min(50, radius))

    obj_data = sim.add_object(mass, x, y, radius)
    return jsonify(obj_data), 201


@app.route('/api/objects/<obj_id>', methods=['DELETE'])
def remove_object(obj_id):
    """Remove an object by ID."""
    if sim.remove_object(obj_id):
        return jsonify({"status": "removed", "id": obj_id})
    return jsonify({"error": "Object not found"}), 404


@app.route('/api/gravity', methods=['PUT'])
def set_gravity():
    """
    Set the simulation gravity level.

    Request body:
      { "level": 9.81 }

    Values:
      Positive → normal gravity (objects fall down)
      Zero     → weightlessness
      Negative → inverted gravity (objects rise up)

    Range: -20.0 to 20.0
    """
    data = request.get_json()
    if not data or 'level' not in data:
        return jsonify({"error": "'level' field required"}), 400

    level = float(data['level'])
    sim.set_gravity(level)
    return jsonify({
        "status": "updated",
        "gravity_level": sim.gravity_level
    })


@app.route('/api/ai', methods=['PUT'])
def toggle_ai():
    """
    Toggle AI stabilization.

    Request body:
      {
        "enabled": true,
        "object_id": "abc123",   — (optional) specific object
        "target_x": 400,         — (optional) target X position
        "target_y": 300           — (optional) target Y position
      }

    If object_id is provided: toggles AI for that specific object
    If not: toggles global AI flag
    """
    data = request.get_json()
    if not data:
        return jsonify({"error": "JSON body required"}), 400

    enabled = bool(data.get('enabled', False))
    obj_id = data.get('object_id')
    target_x = data.get('target_x')
    target_y = data.get('target_y')

    if target_x is not None:
        target_x = float(target_x)
    if target_y is not None:
        target_y = float(target_y)

    sim.toggle_ai(enabled, obj_id, target_x, target_y)

    return jsonify({
        "status": "updated",
        "ai_enabled": sim.ai_enabled,
        "object_id": obj_id
    })


@app.route('/api/telemetry/<obj_id>', methods=['GET'])
def get_telemetry(obj_id):
    """Get AI decision telemetry for a specific object."""
    telemetry = sim.get_telemetry(obj_id)
    return jsonify(telemetry)


@app.route('/api/reset', methods=['POST'])
def reset_simulation():
    """Reset the entire simulation to initial state."""
    global sim
    sim = SimulationManager()
    return jsonify({"status": "reset"})


# ──────────────────────────────────────────────
# Run Server
# ──────────────────────────────────────────────

if __name__ == '__main__':
    print("=" * 60)
    print("  Anti-Gravity Simulation System")
    print("  Backend API running on http://localhost:5000")
    print("  Open http://localhost:5000 in your browser")
    print("=" * 60)
    app.run(debug=True, host='0.0.0.0', port=5000)
