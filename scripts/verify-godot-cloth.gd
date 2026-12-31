extends SceneTree
# Copied into a disposable Godot project by test-godot-cloth.py.
const Cloth = preload("res://CompanionCloth.gd")
const DT := 1.0 / 60.0

var app := Cloth.new()
var rendered := DisplayServer.get_name() != "headless"


func _initialize() -> void:
	call_deferred("run")


func run() -> void:
	root.add_child(app)
	app.set_process(false)
	for path in OS.get_cmdline_user_args():
		print("Checking ", path.get_file())
		assert(app.load_avatar(path) == OK, app.last_error)
		assert(app._contacts.size() >= 8)
		assert(app._panels.size() >= 2)
		assert(app.player.is_playing())
		var head := app.avatar.find_child("Wolf3D_Head", true, false) as MeshInstance3D
		if head:
			assert(head.get_blend_shape_count() > 0, "Lost face shapes")
		var rig := app.skeleton
		var hips := rig.find_bone("Hips")
		var player := app.player
		player.callback_mode_process = AnimationMixer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL
		player.advance(0)
		var start := rig.get_bone_pose(hips)
		for frame in 18:
			player.advance(DT)
			app._process(DT)
		assert(not rig.get_bone_pose(hips).is_equal_approx(start), "Imported take did not animate")
		inspect_surfaces()

		# Create two new, opposite actions in this host after GLB import.
		# Compare the deformed vertices in bind space to exclude rigid movement.
		var path_to_rig := player.get_node(player.root_node).get_path_to(rig)
		var library := AnimationLibrary.new()
		player.add_animation_library(&"test", library)
		var first := {}
		app.breeze = 0
		for sign_x in [-1, 1]:
			player.stop()
			rig.reset_bone_poses()
			var clip := Animation.new()
			clip.length = 0.5
			var track := clip.add_track(Animation.TYPE_POSITION_3D)
			clip.track_set_path(track, NodePath(str(path_to_rig) + ":Hips"))
			var rest := rig.get_bone_rest(hips).origin
			clip.position_track_insert_key(track, 0, rest)
			clip.position_track_insert_key(track, 0.4, rest + Vector3(sign_x * 0.36, 0, 0))
			library.add_animation(str(sign_x), clip)
			player.play("test/" + str(sign_x))
			player.advance(0)
			for frame in 12:
				player.advance(DT)
				app._process(DT)
			assert((rig.get_bone_pose_position(hips).x - rest.x) * sign_x > 0.1)
			inspect_surfaces()
			for panel in app._panels:
				if sign_x < 0:
					first[panel.label] = panel.positions.duplicate()
					continue
				var peak := 0.0
				for i in panel.positions.size():
					peak = maxf(peak, panel.positions[i].distance_to(first[panel.label][i]))
				print("  ", panel.label, " ", panel.mass.size(), " particles, reversal delta %.3f mm" % (peak * 1000))
				assert(peak > 0.0001, "Missing response to replacement clips")
		app.simulate = false
		inspect_surfaces(false)
		app.simulate = true
		assert(app.load_avatar("res://linked.avatar") == ERR_INVALID_DATA)
		assert("External" in app.last_error and app.skeleton == rig and is_instance_valid(rig))
	print("GODOT CLOTH VERIFIED ", "with rendered vertex buffers" if rendered else "headless")
	quit()


func inspect_surfaces(enabled := true) -> void:
	for panel in app._panels:
		var node := app.avatar.find_child(panel.label, true, false) as MeshInstance3D
		assert(node and node.mesh == panel.mesh and node.get_blend_shape_count() == 0)
		var material := node.get_active_material(0) as StandardMaterial3D
		assert(material != null)
		if not panel.columns:
			assert(material.albedo_texture, "Embedded texture missing")
		# Godot's headless dummy renderer ignores surface_update_vertex_region.
		# Under OpenGL, verify the actual renderer's mesh data as well.
		var buffer: PackedVector3Array = node.mesh.surface_get_arrays(0)[Mesh.ARRAY_VERTEX] if rendered else panel.positions
		assert(buffer.size() == panel.rest.size())
		var fixed := 0
		var moved := 0
		for i in buffer.size():
			assert(buffer[i].is_finite() and buffer[i].is_equal_approx(panel.positions[i]))
			var distance := panel.rest[i].distance_to(buffer[i])
			assert(distance <= panel.travel + 0.00001)
			if not panel.mass[panel.particle[i]]:
				fixed += 1
				assert(distance < 0.00001)
			elif distance > 0.00001:
				moved += 1
		assert(fixed > 0 and (moved > 0 if enabled else moved == 0))
