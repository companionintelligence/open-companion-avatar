// Editor-only integration test. Installed in a scratch project by test-unity-cloth.py.
#if UNITY_EDITOR
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEngine;
using Object = UnityEngine.Object;

#if UNITY_6000_7_OR_NEWER
[Unity.Scripting.LifecycleManagement.NoAutoStaticsCleanup]
#endif
public static class VerifyUnityCloth
{
    const string Key = "CompanionClothTest";
    static int first = -1, previous = -1;
    static GameObject model;
    static Transform hips;
    static Vector3 rest;
    static GameObject[] avatars;
    static AnimationClip[] clips;
    static Cloth[][] garments;
    static float[] peak;

    static void Expect(bool success, string message)
    {
        if (!success) throw new Exception(message);
    }

    public static void Run()
    {
        string file = Environment.GetEnvironmentVariable("COMPANION_TEST_GLB");
        string path = CompanionClothImporter.Import(file);
        string package = Environment.GetEnvironmentVariable("COMPANION_TEST_PACKAGE");
        if (!string.IsNullOrEmpty(package))
        {
            string folder = Path.GetDirectoryName(path).Replace('\\', '/');
#if UNITY_6000_7_OR_NEWER
            UnityEditor.AssetPackage.Package.Export(new UnityEditor.AssetPackage.ExportPackageParameters(
                folder, package, "", ExportPackageOptions.Recurse));
#else
            AssetDatabase.ExportPackage(folder, package, ExportPackageOptions.Recurse);
#endif
            Expect(File.Exists(package), "Could not write the Unity package.");
        }
        SessionState.SetString(Key, path);
        // Let the asset database and the search index finish their first
        // editor update before loading the play-mode scene.
        EditorApplication.update += Enter;
    }

    static void Enter()
    {
        if (EditorApplication.isUpdating || EditorApplication.isCompiling) return;
        EditorApplication.update -= Enter;
        Setup();
        EditorApplication.EnterPlaymode();
    }

    [InitializeOnLoadMethod]
    static void Setup()
    {
        if (!string.IsNullOrEmpty(SessionState.GetString(Key, "")))
        {
            EditorApplication.update -= Tick;
            EditorApplication.update += Tick;
        }
    }

    static void Begin()
    {
        Time.captureFramerate = 60;
        var prefab = AssetDatabase.LoadAssetAtPath<GameObject>(SessionState.GetString(Key, ""));
        model = Object.Instantiate(prefab);
        hips = model.GetComponentsInChildren<Transform>().Single(t => t.name == "Hips");
        rest = hips.localPosition;
        var animator = model.GetComponent<Animator>();
        Expect(animator && animator.runtimeAnimatorController.animationClips.Length > 0, "No imported animation.");
        var rigid = model.GetComponentsInChildren<MeshFilter>();
        int expectedRigid = int.Parse(Environment.GetEnvironmentVariable("COMPANION_TEST_RIGID"));
        Expect(rigid.Length == expectedRigid && rigid.All(r => r.sharedMesh && r.GetComponent<MeshRenderer>()),
            "Lost rigid attachments.");
        var renderers = model.GetComponentsInChildren<SkinnedMeshRenderer>();
        var fitted = renderers.SingleOrDefault(r => r.name == "Expression");
        if (fitted != null)
        {
            var face = fitted.sharedMesh;
            Expect(face.blendShapeCount == 66 && face.GetBlendShapeIndex("jawOpen") >= 0,
                "Missing fitted facial shapes.");
            var moves = new Vector3[face.vertexCount];
            face.GetBlendShapeFrameVertices(face.GetBlendShapeIndex("jawOpen"), 0, moves, null, null);
            Expect(moves.Any(v => v.sqrMagnitude > 1e-8f) && moves.Any(v => v.sqrMagnitude == 0),
                "Invalid sparse jaw deltas.");
            var curves = AnimationUtility.GetCurveBindings(animator.runtimeAnimatorController.animationClips[0]);
            Expect(curves.Any(b => b.type == typeof(SkinnedMeshRenderer) && b.propertyName.StartsWith("blendShape.")),
                "The imported face has no animated weights.");
            Expect(!curves.Any(b => b.propertyName.StartsWith("blendShape.Cloth_")), "Baked cloth conflicts with native Cloth.");
            Expect(face.colors.Length == face.vertexCount, "Lost fitted vertex colours.");
        }
        Expect(renderers.Any(r => r.sharedMaterial.mainTexture), "Missing embedded texture.");
        foreach (var r in renderers)
        {
            Mesh mesh = r.sharedMesh;
            for (int i = 0; i < mesh.blendShapeCount; ++i)
                Expect(!mesh.GetBlendShapeName(i).StartsWith("Cloth_"), "Recorded cloth survived.");
            if (r.name == "Wolf3D_Head") Expect(mesh.GetBlendShapeIndex("jawOpen") >= 0, "Missing expression.");
        }

        // Replace the original body motion on two independent prefab instances.
        // Opposite translations keep the rig rotations identical, so comparing
        // each free particle relative to a fixed pin excludes rigid translation.
        avatars = new GameObject[2];
        clips = new AnimationClip[2];
        garments = new Cloth[2][];
        string path = AnimationUtility.CalculateTransformPath(hips, model.transform);
        for (int i = 0; i < avatars.Length; ++i)
        {
            avatars[i] = Object.Instantiate(prefab);
            avatars[i].GetComponent<Animator>().enabled = false;
            garments[i] = avatars[i].GetComponentsInChildren<Cloth>();
            clips[i] = new AnimationClip { legacy = true };
            clips[i].SetCurve(path, typeof(Transform), "localPosition.x",
                AnimationCurve.Linear(0, rest.x, .25f, rest.x + (i == 0 ? -.18f : .18f)));
        }
        peak = new float[garments[0].Length];
        // Fitted humans use one combined mesh. Other Studio looks use separate panels.
        if (fitted != null)
            Expect(peak.Length == 1 && garments[0][0].name == "Wolf3D_Outfit_Top", "Missing fitted garment.");
        else Expect(peak.Length >= 2, "Missing native cloth panels.");
        foreach (var c in garments[0])
        {
            var co = c.coefficients;
            if (fitted != null)
            {
                var indices = new List<uint>();
                c.GetSelfAndInterCollisionIndices(indices);
                Expect(c.enableContinuousCollision && c.useVirtualParticles > 0, "No swept or virtual contacts.");
                Expect(c.selfCollisionDistance > 0 && c.selfCollisionStiffness > 0 &&
                    indices.Count > 1 && indices.All(v => v < co.Length), "Missing particle self-collision.");
            }
            Expect(c.capsuleColliders.Length > 0 && c.capsuleColliders.All(p => p), "Unbound cloth colliders.");
            Expect(co.Any(k => k.maxDistance == 0) && co.Any(k => k.maxDistance > 0), "Missing pins or free vertices.");
            Debug.Log($"CLOTH {c.name}: {co.Length} particles, {co.Count(k => k.maxDistance == 0)} pins.");
        }
    }

    static void Compare()
    {
        for (int g = 0; g < peak.Length; g++)
        {
            var co = garments[0][g].coefficients;
            Vector3[] a = garments[0][g].vertices, b = garments[1][g].vertices;
            int pin = Array.FindIndex(co, p => p.maxDistance == 0);
            Vector3 rigid = a[pin] - b[pin];
            if (rigid.magnitude < .03f) continue;
            for (int i = 0; i < co.Length; ++i)
            {
                float motion = (a[i] - b[i] - rigid).magnitude;
                Expect(motion < 3, "Invalid cloth motion.");
                if (co[i].maxDistance == 0) Expect(motion < .0005f, "Pinned vertex drifted.");
                else peak[g] = Mathf.Max(peak[g], motion);
            }
        }
    }

    static void Tick()
    {
        if (!EditorApplication.isPlaying || Time.frameCount == previous) return;
        previous = Time.frameCount;
        try
        {
            if (first < 0) { first = previous; Begin(); }
            int frame = previous - first;
            for (int i = 0; i < avatars.Length; ++i)
                clips[i].SampleAnimation(avatars[i], Mathf.Min(.25f, frame / 60f));
            if (frame > 1) Compare();
            if (frame < 26) return;
            Expect((hips.localPosition - rest).magnitude > .0001f, "Imported clip did not advance.");
            for (int g = 0; g < peak.Length; ++g)
            {
                Debug.Log($"CLOTH {garments[0][g].name}: relative response {peak[g]:F6} m.");
                Expect(peak[g] > .0001f, "No secondary motion under a new clip.");
            }
            Debug.Log("CLOTH VERIFIED");
            SessionState.EraseString(Key);
            EditorApplication.Exit(0);
        }
        catch (Exception error)
        {
            Debug.LogError("CLOTH TEST FAILED: " + error);
            EditorApplication.Exit(1);
        }
    }
}
#endif
