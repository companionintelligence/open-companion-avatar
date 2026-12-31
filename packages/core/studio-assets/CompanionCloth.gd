class_name CompanionCloth
extends Node3D
## Local Studio GLB importer and live position-based cloth for Godot 4.
## Attach to a Node3D. Assign Source, or call load_avatar() after entering the tree.
## Use player for any compatible AnimationLibrary. Bone poses are read after playback.

@export_file("*.glb", "*.avatar") var source: String
@export var autoplay := true
@export var loop_motion := true
## Set to -1 to follow the garment's exported wind setting.
@export_range(-1.0, 100.0) var breeze := -1.0
@export var simulate := true:
	set(value):
		if simulate != value:
			simulate = value
			reset_cloth()

var avatar: Node3D
var skeleton: Skeleton3D
var player: AnimationPlayer
var last_error := ""
var _panels: Array[ClothPanel] = []
var _contacts: Array[Contact] = []
var _elapsed := 0.0
var _remaining := 0.0
var _last_clip: StringName
var _last_position := 0.0
var _gravity := -9.81
var _source_breeze := 0.0

const STEP := 1.0 / 60.0
const MAX_SIZE := 96 * 1024 * 1024


func _ready() -> void:
	# The AnimationPlayer's default priority is zero.
	process_priority = 100
	if not source.is_empty() and load_avatar(source) != OK:
		push_error(last_error)


func _fail(reason: String) -> Error:
	last_error = reason
	return ERR_INVALID_DATA


func load_avatar(path: String) -> Error:
	if not is_inside_tree():
		return _fail("Add the cloth node to the scene tree before loading.")
	if not (path.begins_with("res://") or path.begins_with("user://") or path.is_absolute_path()):
		return _fail("Choose a local Studio GLB.")
	var file := FileAccess.open(path, FileAccess.READ)
	if file == null or file.get_length() < 28 or file.get_length() > MAX_SIZE:
		return _fail("Choose a readable self-contained GLB up to 96 MiB.")
	var bytes := file.get_buffer(file.get_length())
	file.close()
	var length := bytes.decode_u32(12)
	if bytes.decode_u32(0) != 0x46546c67 or bytes.decode_u32(4) != 2 or bytes.decode_u32(8) != bytes.size() \
			or bytes.decode_u32(16) != 0x4e4f534a or length > bytes.size() - 28 \
			or bytes.decode_u32(24 + length) != 0x004e4942 or bytes.decode_u32(20 + length) != bytes.size() - 28 - length:
		return _fail("Expected a binary glTF 2.0 with one JSON and one BIN chunk.")
	var parsed = JSON.parse_string(bytes.slice(20, 20 + length).get_string_from_utf8())
	if not parsed is Dictionary:
		return _fail("Invalid GLB header.")
	var doc: Dictionary = parsed
	for item in doc.get("images", []) + doc.get("buffers", []):
		if not item is Dictionary or item.has("uri"):
			return _fail("External images and buffers are disabled.")
	var scenes: Array = doc.get("scenes", [])
	var active := int(doc.get("scene", 0))
	if active < 0 or active >= scenes.size():
		return _fail("Missing scene.")
	var extras: Dictionary = scenes[active].get("extras", {})
	var outfit: Dictionary = extras.get("companionCloth", {})
	var solver: Dictionary = extras.get("companionClothSolver", {})
	if outfit.get("version") != 1 or solver.get("version") != 1 or solver.get("stepHz") != 60 \
			or solver.get("solver") != "position-based":
		return _fail("Export the avatar from Studio with version 1 cloth constraints.")
	var fabric: Dictionary = solver.get("fabrics", {}).get(outfit.get("fabric", ""), {})
	var panels: Array = solver.get("panels", [])
	if fabric.is_empty() or panels.is_empty() or panels.size() > 3:
		return _fail("Select an enabled fabric and a Studio garment before exporting.")
	var pins := {}
	for node in doc.get("nodes", []):
		if node.has("mesh"):
			pins[node.get("name", "")] = node.get("extras", {}).get("scanPins", [])
	# Strip just the recorded garment targets before constructing the Godot scene.
	scenes[active].erase("extras")
	var prepared := _prepare(doc, bytes.slice(28 + length), panels)
	if prepared.is_empty():
		return _fail("Unsupported Studio geometry or cloth recording.")
	var importer := GLTFDocument.new()
	var state := GLTFState.new()
	if importer.append_from_buffer(prepared, "", state) != OK:
		return _fail("Godot could not read this embedded GLB.")
	var model := importer.generate_scene(state) as Node3D
	if not model:
		return _fail("Missing avatar scene.")
	var rigs := model.find_children("*", "Skeleton3D", true, false)
	if rigs.size() != 1:
		model.free()
		return _fail("Expected one skinned Studio skeleton.")
	var rig := rigs[0] as Skeleton3D
	var next: Array[ClothPanel] = []
	for definition: Dictionary in panels:
		var label := str(definition.get("node", ""))
		var mesh := model.find_child(label, true, false) as MeshInstance3D
		var piece := ClothPanel.new()
		if not mesh or not piece.bind_mesh(mesh, rig, definition, pins.get(label, []), fabric):
			model.free()
			return _fail("Invalid solver or skin on " + label)
		next.append(piece)
	var capsules: Array[Contact] = []
	for body: Dictionary in solver.get("capsules", []).slice(0, 32):
		var a := rig.find_bone(str(body.get("start", "")))
		var b := rig.find_bone(str(body.get("end", "")))
		var radius := float(body.get("radius", 0.0))
		if a >= 0 and b >= 0 and radius > 0 and radius <= 0.5:
			capsules.append(Contact.new(a, b, radius))
	if is_instance_valid(avatar):
		avatar.free()
	avatar = model
	skeleton = rig
	_panels = next
	_contacts = capsules
	_gravity = clampf(solver.get("gravityY", -9.81), -30, 30)
	_source_breeze = clampf(outfit.get("breeze", 0.0), 0, 100)
	source = path
	add_child(avatar)
	var players := avatar.find_children("*", "AnimationPlayer", true, false)
	if players.is_empty():
		player = AnimationPlayer.new()
		avatar.add_child(player)
	else:
		player = players[0] as AnimationPlayer
	reset_cloth()
	last_error = ""
	if autoplay:
		for clip in player.get_animation_list():
			if clip != "RESET":
				if loop_motion:
					player.get_animation(clip).loop_mode = Animation.LOOP_LINEAR
				player.play(clip)
				break
	return OK


# Godot 4.5 rejects KHR_mesh_quantization as a required extension. Expand the
# Studio exporter’s signed normalized normal and tangent streams into floats.
static func _expand(doc: Dictionary, binary: PackedByteArray, accessor: Dictionary) -> bool:
	var width := 3 if accessor.type == "VEC3" else 4
	var view: Dictionary = doc.bufferViews[int(accessor.bufferView)]
	var start := int(view.get("byteOffset", 0)) + int(accessor.get("byteOffset", 0))
	var count := int(accessor.count)
	var stride := int(view.get("byteStride", width * 2))
	if accessor.componentType != 5122 or not accessor.get("normalized", false) or start < 0 \
			or stride < width * 2 or count < 1 or count > 200000 or start + (count - 1) * stride + width * 2 > binary.size():
		return false
	var values := PackedFloat32Array()
	values.resize(width * count)
	for i in count:
		for k in width:
			values[i * width + k] = maxf(-1.0, binary.decode_s16(start + i * stride + k * 2) / 32767.0)
	accessor.bufferView = doc.bufferViews.size()
	accessor.byteOffset = 0
	accessor.componentType = 5126
	accessor.erase("normalized")
	accessor.erase("min")
	accessor.erase("max")
	doc.bufferViews.append({"buffer": 0, "byteOffset": binary.size(), "byteLength": values.size() * 4})
	binary.append_array(values.to_byte_array())
	return true


static func _prepare(doc: Dictionary, binary: PackedByteArray, panels: Array) -> PackedByteArray:
	var names := {}
	for panel in panels:
		names[panel.node] = true
	var recorded := {}
	for index in doc.nodes.size():
		var node: Dictionary = doc.nodes[index]
		if not node.has("mesh"):
			continue
		var mesh: Dictionary = doc.meshes[int(node.mesh)]
		for primitive: Dictionary in mesh.primitives:
			for key in ["NORMAL", "TANGENT"]:
				if not primitive.attributes.has(key):
					continue
				var a: Dictionary = doc.accessors[int(primitive.attributes[key])]
				if a.componentType != 5126 and not _expand(doc, binary, a):
					return PackedByteArray()
			if names.has(node.get("name", "")) and primitive.has("targets"):
				var shapes: Array = mesh.get("extras", {}).get("targetNames", [])
				if shapes.size() != primitive.targets.size() or not shapes.all(func(s): return str(s).begins_with("Cloth_")):
					return PackedByteArray()
				recorded[index] = true
				primitive.erase("targets")
				node.erase("weights")
				mesh.erase("weights")
				mesh.extras.erase("targetNames")
	for take: Dictionary in doc.get("animations", []):
		for i in range(take.channels.size() - 1, -1, -1):
			var target: Dictionary = take.channels[i].target
			if target.path == "weights" and recorded.has(int(target.node)):
				take.channels.remove_at(i)
	# The embedded surface simulation owns secondary motion in this host.
	doc.get("extensions", {}).erase("VRMC_springBone")
	for field in ["extensionsUsed", "extensionsRequired"]:
		if doc.has(field):
			doc[field].erase("KHR_mesh_quantization")
			doc[field].erase("VRMC_springBone")
			if doc[field].is_empty():
				doc.erase(field)
	doc.buffers[0].byteLength = binary.size()
	var json := JSON.stringify(doc, "", false, true).to_utf8_buffer()
	while json.size() % 4:
		json.append(32)
	var out := PackedByteArray()
	out.resize(20)
	out.encode_u32(0, 0x46546c67)
	out.encode_u32(4, 2)
	out.encode_u32(8, 28 + json.size() + binary.size())
	out.encode_u32(12, json.size())
	out.encode_u32(16, 0x4e4f534a)
	out.append_array(json)
	out.resize(28 + json.size())
	out.encode_u32(20 + json.size(), binary.size())
	out.encode_u32(24 + json.size(), 0x004e4942)
	out.append_array(binary)
	return out


func reset_cloth() -> void:
	_elapsed = 0.0
	_remaining = 0.0
	_last_position = 0.0
	_last_clip = &""
	for panel in _panels:
		panel.reset()


func _process(delta: float) -> void:
	if not simulate or not is_instance_valid(skeleton):
		return
	if is_instance_valid(player) and player.is_playing():
		var clip := player.current_animation
		var time := player.current_animation_position
		var forward := player.get_playing_speed() >= 0
		var looped := time + 0.001 < _last_position if forward else time - 0.001 > _last_position
		if _last_clip != clip or looped:
			reset_cloth()
		_last_position = time
		_last_clip = clip
	_remaining += clampf(delta, 0.0, 4.0 * STEP)
	var steps := floori(_remaining / STEP)
	if steps == 0:
		return
	_remaining -= steps * STEP
	var pose: Array[Transform3D] = []
	var world := skeleton.global_transform
	for i in skeleton.get_bone_count():
		pose.append(world * skeleton.get_bone_global_pose(i))
	for capsule in _contacts:
		capsule.follow(pose)
	# The garments share a read-only pose. Keep scene and rendering operations
	# on the main thread while solving each set of constraints independently.
	var tasks := PackedInt64Array()
	var wind := _source_breeze if breeze < 0 else clampf(breeze, 0, 100)
	for panel in _panels:
		tasks.append(WorkerThreadPool.add_task(panel.advance.bind(pose, _contacts, steps, _elapsed, _gravity, wind * 0.01)))
	for i in tasks.size():
		WorkerThreadPool.wait_for_task_completion(tasks[i])
		_panels[i].upload()
	_elapsed += steps * STEP


class Contact:
	var a: int
	var b: int
	var radius: float
	var base: Vector3
	var axis: Vector3
	var inverse_length_squared: float

	func _init(start: int, end: int, r: float) -> void:
		a = start
		b = end
		radius = r

	func follow(pose: Array[Transform3D]) -> void:
		base = pose[a].origin
		axis = pose[b].origin - base
		inverse_length_squared = 1.0 / maxf(1.0e-8, axis.length_squared())


# Each panel owns its mesh and its simulation state. Only the exported coarse
# particles are integrated. Their offsets drive the detailed textured vertices.
class ClothPanel:
	var label: String
	var mesh: ArrayMesh
	var rest: PackedVector3Array
	var positions: PackedVector3Array
	var normals: PackedVector3Array
	var particle: PackedInt32Array
	var vertices: PackedInt32Array
	var mass: PackedFloat32Array
	var joints: PackedInt32Array
	var weights: PackedFloat32Array
	var bones := PackedInt32Array()
	var bind: Array[Transform3D] = []
	var palette: Array[Transform3D] = []
	var inverse: Array[Basis] = []
	var links := PackedInt32Array()
	var lengths := PackedFloat32Array()
	var strength := PackedFloat32Array()
	var current := PackedVector3Array()
	var previous := PackedVector3Array()
	var target := PackedVector3Array()
	var last := PackedVector3Array()
	var anchor := PackedVector3Array()
	var out := PackedVector3Array()
	var offset := PackedVector3Array()
	var limit := PackedFloat32Array()
	var neighbors := PackedInt32Array()
	var smoothed := PackedVector3Array()
	var stretch_count := 0
	var iterations: int
	var columns: int
	var travel: float
	var drag: float
	var tether: float
	var pressure: float
	var fresh := true
	var normal_offset := 0
	var normal_stride := 0
	var normal_bytes := PackedByteArray()

	func bind_mesh(node: MeshInstance3D, rig: Skeleton3D, panel: Dictionary, pins: Array, fabric: Dictionary) -> bool:
		label = node.name
		if not node.skin or not node.mesh or node.mesh.get_surface_count() != 1 or node.get_blend_shape_count() > 0:
			return false
		var arrays := node.mesh.surface_get_arrays(0)
		rest = arrays[Mesh.ARRAY_VERTEX]
		positions = rest.duplicate()
		normals = arrays[Mesh.ARRAY_NORMAL]
		joints = arrays[Mesh.ARRAY_BONES]
		weights = arrays[Mesh.ARRAY_WEIGHTS]
		vertices = PackedInt32Array(panel.get("vertices", []))
		particle = PackedInt32Array(panel.get("particleByVertex", []))
		mass = PackedFloat32Array(panel.get("inverseMass", []))
		columns = int(panel.get("columns", 0))
		iterations = clampi(int(panel.get("iterations", 3)), 1, 8)
		travel = clampf(panel.get("travel", 0), 0, 1.5 if columns else 0.05)
		drag = clampf(fabric.get("drag", 0.98), 0, 1)
		tether = clampf(fabric.get("tether", 0.03), 0, 1)
		pressure = clampf(fabric.get("pressure", 7.5), 0, 25)
		var count := vertices.size()
		if count == 0 or count > 8192 or mass.size() != count or particle.size() != rest.size() \
				or normals.size() != rest.size() or joints.size() != rest.size() * 4 or weights.size() != joints.size() \
				or columns < 0 or (columns > 0 and (columns < 2 or count % columns or count < 2 * columns)):
			return false
		for id in particle:
			if id < 0 or id >= count:
				return false
		for pin in pins:
			if int(pin) < 0 or int(pin) >= particle.size():
				return false
			mass[particle[int(pin)]] = 0.0
		for i in node.skin.get_bind_count():
			var bone := node.skin.get_bind_bone(i)
			if bone < 0:
				bone = rig.find_bone(node.skin.get_bind_name(i))
			if bone < 0 or bone >= rig.get_bone_count():
				return false
			bones.append(bone)
			bind.append(node.skin.get_bind_pose(i))
			palette.append(Transform3D.IDENTITY)
		for index in joints:
			if index < 0 or index >= bones.size():
				return false
		for buffer in [current, previous, target, last, anchor, out, offset, limit, neighbors, smoothed]:
			buffer.resize(count)
		inverse.resize(count)
		for i in count:
			var v := vertices[i]
			if v < 0 or v >= rest.size() or particle[v] != i or mass[i] < 0 or mass[i] > 1:
				return false
			if columns:
				if i < columns:
					mass[i] = 0
				limit[i] = rest[v].distance_to(rest[vertices[i % columns]]) * 1.025
		if not _constraints(panel.get("stretchPairs", []), fabric.get("stretch", 0.8), true):
			return false
		stretch_count = links.size()
		if not _constraints(panel.get("bendPairs", []), fabric.get("bend", 0.18), false):
			return false
		mesh = ArrayMesh.new()
		mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays, [], {}, Mesh.ARRAY_FLAG_USE_DYNAMIC_UPDATE)
		mesh.surface_set_material(0, node.mesh.surface_get_material(0))
		mesh.custom_aabb = node.mesh.get_aabb().grow(1.5)
		node.mesh = mesh
		if columns:
			var format := mesh.surface_get_format(0)
			normal_stride = RenderingServer.mesh_surface_get_format_normal_tangent_stride(format, rest.size())
			normal_offset = RenderingServer.mesh_surface_get_format_offset(format, rest.size(), Mesh.ARRAY_NORMAL)
			var raw: PackedByteArray = RenderingServer.mesh_get_surface(mesh.get_rid(), 0).get("vertex_data", PackedByteArray())
			if normal_stride >= 4 and raw.size() >= normal_offset + normal_stride * rest.size():
				normal_bytes = raw.slice(normal_offset, normal_offset + normal_stride * rest.size())
		return true

	func _constraints(pairs: Array, stiffness: float, stretch: bool) -> bool:
		if pairs.size() % 2 or pairs.size() > vertices.size() * 32:
			return false
		for k in range(0, pairs.size(), 2):
			var a := int(pairs[k])
			var b := int(pairs[k + 1])
			if a < 0 or b < 0 or a >= vertices.size() or b >= vertices.size():
				return false
			var total := mass[a] + mass[b]
			if total <= 0:
				continue
			var length := rest[vertices[a]].distance_to(rest[vertices[b]])
			if length < 0.0001:
				continue
			links.append(a)
			links.append(b)
			lengths.append(length)
			strength.append(clampf(stiffness, 0, 1) / total)
			if stretch:
				neighbors[a] += 1
				neighbors[b] += 1
		return true

	func reset() -> void:
		fresh = true
		positions = rest.duplicate()
		mesh.surface_update_vertex_region(0, 0, positions.to_byte_array())
		if columns:
			_update_normals(true)

	func _anchors(pose: Array[Transform3D]) -> float:
		for i in palette.size():
			palette[i] = pose[bones[i]] * bind[i]
		var scale := palette[0].basis.y.length()
		if scale < 1.0e-6:
			return 0
		for i in vertices.size():
			var v := vertices[i]
			var basis := Basis(Vector3.ZERO, Vector3.ZERO, Vector3.ZERO)
			var origin := Vector3.ZERO
			for k in range(v * 4, v * 4 + 4):
				var weight := weights[k]
				if weight <= 0:
					continue
				var transform := palette[joints[k]]
				basis.x += transform.basis.x * weight
				basis.y += transform.basis.y * weight
				basis.z += transform.basis.z * weight
				origin += transform.origin * weight
			last[i] = target[i]
			target[i] = basis * rest[v] + origin
			inverse[i] = basis.inverse() if absf(basis.determinant()) > 1.0e-9 else Basis.IDENTITY
			out[i] = (basis * (Vector3.FORWARD if columns else normals[v])).normalized()
			if fresh or last[i].distance_squared_to(target[i]) > 0.1444 * scale * scale:
				previous[i] = target[i]
				current[i] = target[i]
				last[i] = target[i]
		fresh = false
		return scale

	func advance(pose: Array[Transform3D], contacts: Array[Contact], steps: int, time: float, gravity: float, wind: float) -> void:
		var scale := _anchors(pose)
		if not scale:
			return
		var gust := pressure * wind
		for sub in steps:
			time += STEP
			var ratio := float(sub + 1) / steps
			for i in vertices.size():
				anchor[i] = last[i].lerp(target[i], ratio)
				if not mass[i]:
					current[i] = anchor[i]
					continue
				var velocity := (current[i] - previous[i]) * drag
				previous[i] = current[i]
				var force := Vector3(0, gravity, 0)
				if gust > 0:
					var phase := time * 3.6 + current[i].y * 4 - current[i].x * 2
					force += gust * Vector3(0.82 + 0.24 * sin(phase) + 0.12 * sin(phase * 2.43), 0.19 * sin(phase), -0.42 - 0.21 * cos(phase))
				current[i] += velocity + force * (STEP * STEP * scale * mass[i])
				if not columns:
					current[i] = current[i].lerp(anchor[i], tether)
			for iteration in iterations:
				for k in lengths.size():
					var a := links[2 * k]
					var b := links[2 * k + 1]
					var delta := current[b] - current[a]
					var length := delta.length()
					if length < 1.0e-7:
						continue
					var wanted := lengths[k] * scale
					if not columns:
						wanted = lerpf(anchor[a].distance_to(anchor[b]), wanted, 0.3)
					var repair := delta * ((1.0 - wanted / length) * strength[k])
					current[a] += repair * mass[a]
					current[b] -= repair * mass[b]
				_collide(contacts, scale)
		_write_mesh()

	func _collide(contacts: Array[Contact], scale: float) -> void:
		for i in vertices.size():
			if not mass[i]:
				continue
			if not columns:
				# The animated outside surface is the fitted garment's backstop.
				var drift := (current[i] - anchor[i]).limit_length(travel * scale * mass[i])
				current[i] = anchor[i] + drift - out[i] * minf(0, drift.dot(out[i]))
				continue
			var pin := current[i % columns]
			var point := pin + (current[i] - pin).limit_length(limit[i] * scale)
			for c in contacts:
				var delta := point - c.base
				delta -= c.axis * clampf(delta.dot(c.axis) * c.inverse_length_squared, 0, 1)
				var d := delta.length_squared()
				var r := c.radius * scale
				if d < r * r and d > 1.0e-10:
					point += delta * (r / sqrt(d) - 1.0)
			if limit[i] < 0.84:
				var back := (0.013 - 0.04 * smoothstep(0.22, 0.52, limit[i]) - 0.43 * smoothstep(0.58, 0.84, limit[i])) * scale
				point += out[i] * maxf(0, back - (point - anchor[i]).dot(out[i]))
			current[i] = point

	func _write_mesh() -> void:
		# Undo skinning on the displacement only. Godot still deforms the
		# original high-resolution mesh on the GPU with its full skin weights.
		for i in vertices.size():
			offset[i] = (inverse[i] * (current[i] - target[i])).limit_length(travel)
		if not columns:
			smoothed.fill(Vector3.ZERO)
			for k in range(0, stretch_count, 2):
				var a := links[k]
				var b := links[k + 1]
				smoothed[a] += offset[b]
				smoothed[b] += offset[a]
			for i in vertices.size():
				if mass[i] and neighbors[i]:
					offset[i] = offset[i] * 0.6 + smoothed[i] * (0.4 / neighbors[i])
		for i in positions.size():
			positions[i] = rest[i] + offset[particle[i]]

	func upload() -> void:
		mesh.surface_update_vertex_region(0, 0, positions.to_byte_array())
		if columns:
			_update_normals(false)

	func _update_normals(restore: bool) -> void:
		if normal_bytes.is_empty():
			return
		for i in vertices.size():
			var normal := normals[vertices[i]]
			if not restore:
				var u := positions[vertices[i + 1 if i % columns < columns - 1 else i]] - positions[vertices[i - 1 if i % columns else i]]
				var v := positions[vertices[i + columns if i + columns < vertices.size() else i]] - positions[vertices[i - columns if i >= columns else i]]
				normal = u.cross(v).normalized()
			var encoded := normal.octahedron_encode()
			var at := vertices[i] * normal_stride
			normal_bytes.encode_u16(at, roundi(encoded.x * 65535.0))
			normal_bytes.encode_u16(at + 2, roundi(encoded.y * 65535.0))
		mesh.surface_update_vertex_region(0, normal_offset, normal_bytes)
