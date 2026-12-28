extends Node3D
# The character and solver live entirely on $Avatar. This script adds a new
# Godot animation, controls and an orbit camera to demonstrate replacement.
const Cloth = preload("res://CompanionCloth.gd")

@onready var avatar: Cloth = $Avatar
@onready var choice: OptionButton = $HUD/Controls/Clip
var clips: Array[StringName] = []
var angle := 0.12
var distance := 4.55


func _ready() -> void:
	process_priority = 110
	_camera()
	if not avatar.player:
		$HUD/Hint.text = avatar.last_error
		$HUD/Controls.hide()
		return
	if avatar.player.is_playing():
		clips.append(avatar.player.current_animation)
		choice.add_item("Imported action")
	_add_turn()
	clips.append(&"demo/Pivot")
	choice.add_item("Godot pivot turn")
	choice.item_selected.connect(_play)
	$HUD/Controls/Reset.pressed.connect(func(): _play(choice.selected))
	$HUD/Controls/Enabled.toggled.connect(func(active): avatar.simulate = active)
	$HUD/Controls/Wind.toggled.connect(func(active): avatar.breeze = 95 if active else 0)
	avatar.breeze = 0
	_play(0)


func _add_turn() -> void:
	var rig := avatar.skeleton
	var player := avatar.player
	var path := player.get_node(player.root_node).get_path_to(rig)
	var initial := rig.get_bone_rest(rig.find_bone("Hips")).basis.get_rotation_quaternion()
	var clip := Animation.new()
	clip.length = 2.4
	clip.loop_mode = Animation.LOOP_LINEAR
	var turn := clip.add_track(Animation.TYPE_ROTATION_3D)
	clip.track_set_path(turn, NodePath(str(path) + ":Hips"))
	for i in 73:
		var phase := float(i) / 72.0
		var yaw := TAU * (phase - sin(TAU * phase) / TAU)
		clip.rotation_track_insert_key(turn, phase * clip.length, Quaternion(Vector3.UP, yaw) * initial)
	var library := AnimationLibrary.new()
	library.add_animation(&"Pivot", clip)
	player.add_animation_library(&"demo", library)


func _play(index: int) -> void:
	avatar.player.stop()
	avatar.skeleton.reset_bone_poses()
	avatar.player.play(clips[index])
	avatar.player.advance(0)
	avatar.reset_cloth()


func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventMouseMotion and event.button_mask & MOUSE_BUTTON_MASK_LEFT:
		angle -= event.relative.x * 0.01
	elif event is InputEventMouseButton and event.pressed:
		if event.button_index == MOUSE_BUTTON_WHEEL_UP:
			distance = maxf(1.6, distance - 0.2)
		if event.button_index == MOUSE_BUTTON_WHEEL_DOWN:
			distance = minf(6, distance + 0.2)


func _process(_delta: float) -> void:
	_camera()


func _camera() -> void:
	var focus := Vector3.ZERO
	if is_instance_valid(avatar.skeleton):
		var rig := avatar.skeleton
		var hips := rig.get_bone_global_pose(rig.find_bone("Hips"))
		var center := to_local(rig.global_transform * hips.origin)
		center.y = 0
		# Follow long strides without making the camera bob on each step.
		focus = center - center.limit_length(0.16)
	$Camera.position = focus + Vector3(sin(angle) * distance, 1.33, cos(angle) * distance)
	$Camera.look_at(to_global(focus + Vector3(0, 0.895, 0)))
	$Ground.position = focus + Vector3(0, -0.005, 0)
