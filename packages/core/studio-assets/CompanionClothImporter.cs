// Install in Assets/Editor. Choose Assets > Import Companion GLB with cloth.
// Converts Studio GLBs to editable Unity assets. No runtime script is installed.
#if UNITY_EDITOR
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using UnityEditor;
using UnityEditor.Animations;
using UnityEngine;
using UnityEngine.Rendering;
using Object = UnityEngine.Object;

public sealed class CompanionClothImporter
{
    [MenuItem("Assets/Import Companion GLB with cloth...")]
    static void Pick()
    {
        string file = EditorUtility.OpenFilePanel("Import Companion avatar", "", "glb");
        if (string.IsNullOrEmpty(file)) return;
        try
        {
            var prefab = AssetDatabase.LoadAssetAtPath<GameObject>(Import(file));
            var avatar = PrefabUtility.InstantiatePrefab(prefab);
            Undo.RegisterCreatedObjectUndo(avatar, "Add Companion avatar");
            Selection.activeObject = avatar;
        }
        catch (Exception error)
        {
            Debug.LogException(error);
            EditorUtility.DisplayDialog("Could not import Studio GLB", error.Message, "OK");
        }
    }

    // Exposed for offline batch conversion. The returned prefab and the assets
    // beside it can be moved together, with their Unity .meta files.
    public static string Import(string file)
    {
        if (new FileInfo(file).Length > 96L * 1024 * 1024)
            throw new InvalidDataException("Choose a self-contained Studio GLB up to 96 MiB.");
        var source = new CompanionClothImporter(File.ReadAllBytes(file));
        var label = new string(Path.GetFileNameWithoutExtension(file)
            .Where(c => char.IsLetterOrDigit(c) || c == '-' || c == '_').Take(48).ToArray());
        return source.Save("Companion " + (label.Length > 0 ? label : "Avatar"));
    }

    // Only the data written by Avatar Studio. Do not follow URIs or deserialize
    // any types from the file. Unsupported encodings fail before asset creation.
#pragma warning disable CS0649
    [Serializable] class Document
    {
        public Attribution asset;
        public int scene;
        public Scene[] scenes;
        public Node[] nodes;
        public Buffer[] buffers;
        public View[] bufferViews;
        public Accessor[] accessors;
        public Skin[] skins;
        public Geometry[] meshes;
        public Surface[] materials;
        public Map[] textures;
        public Image[] images;
        public Take[] animations;
    }
    [Serializable] class Attribution { public string copyright; }
    [Serializable] class Buffer { public string uri; }
    [Serializable] class View { public int buffer, byteOffset, byteLength, byteStride; }
    [Serializable] class Accessor { public int bufferView = -1, byteOffset, count, componentType; public bool normalized; public string type; public Sparse sparse; }
    [Serializable] class Sparse { public int count; public DataRange indices, values; }
    [Serializable] class DataRange { public int bufferView = -1, byteOffset, componentType; }
    [Serializable] class Scene { public Settings extras; }
    [Serializable] class Settings { public Outfit companionCloth; public Solver companionClothSolver; }
    [Serializable] class Outfit { public int version; public string fabric; public float breeze; }
    [Serializable] class Solver { public int version; public Panels[] panels; public Capsule[] capsules; public Fabrics fabrics; }
    [Serializable] class Panels { public string node; public int[] particleByVertex; public float[] inverseMass; public float travel, selfCollisionDistance; public int columns; }
    [Serializable] class Capsule { public string start, end; public float radius; }
    [Serializable] class Fabrics { public Fabric Cotton, Silk, Denim; }
    [Serializable] class Fabric { public float stretch, bend, drag, pressure; }
    [Serializable] class Node
    {
        public string name;
        public float[] translation, scale, rotation, matrix;
        public int[] children;
        public int mesh = -1, skin = -1;
        public Borders extras;
    }
    [Serializable] class Borders { public int[] scanPins; }
    [Serializable] class Skin { public int[] joints; public int inverseBindMatrices; }
    [Serializable] class Geometry { public Primitive[] primitives; public Shapes extras; }
    [Serializable] class Shapes { public string[] targetNames; }
    [Serializable] class Primitive { public int indices = -1, material = -1, mode = 4; public Attributes attributes; public Attributes[] targets; }
    [Serializable] class Attributes { public int POSITION = -1, NORMAL = -1, JOINTS_0 = -1, WEIGHTS_0 = -1, TEXCOORD_0 = -1, COLOR_0 = -1; }
    [Serializable] class Image { public string uri; public int bufferView = -1; }
    [Serializable] class Map { public int source; }
    [Serializable] class Surface { public string name, alphaMode; public float alphaCutoff = .5f; public Pbr pbrMetallicRoughness; public bool doubleSided; }
    [Serializable] class Pbr { public float[] baseColorFactor; public float roughnessFactor = 1, metallicFactor; public TextureRef baseColorTexture; }
    [Serializable] class TextureRef { public int index; }
    [Serializable] class Take { public string name; public Channel[] channels; public Sampler[] samplers; }
    [Serializable] class Channel { public int sampler; public Target target; }
    [Serializable] class Target { public int node; public string path; }
    [Serializable] class Sampler { public int input, output; public string interpolation; }
#pragma warning restore CS0649

    readonly byte[] bytes;
    readonly int offset;
    readonly Document doc;
    readonly Solver solver;
    readonly Outfit outfit;
    readonly Dictionary<int, Material> materials = new Dictionary<int, Material>();
    readonly Dictionary<int, Texture2D> images = new Dictionary<int, Texture2D>();
    readonly Dictionary<string, Transform> joints = new Dictionary<string, Transform>();
    readonly List<(Object asset, string file)> assets = new List<(Object, string)>();
    Transform[] transforms;
    GameObject root;
    string folder;
    CapsuleCollider[] colliders;

    static void Require(bool condition, string error)
    {
        if (!condition) throw new InvalidDataException(error);
    }

    CompanionClothImporter(byte[] data)
    {
        bytes = data;
        Require(bytes.Length >= 28 && I32(0) == 0x46546C67 && I32(4) == 2 && I32(8) == bytes.Length &&
            I32(16) == 0x4E4F534A && I32(12) > 0 && I32(12) <= bytes.Length - 28, "Choose a binary glTF 2.0 file.");
        offset = 28 + I32(12);
        Require(I32(offset - 4) == 0x004E4942 && I32(offset - 8) == bytes.Length - offset,
            "Expected one embedded GLB binary chunk.");
        doc = JsonUtility.FromJson<Document>(Encoding.UTF8.GetString(data, 20, I32(12)));
        Require(doc.buffers?.Length == 1 && string.IsNullOrEmpty(doc.buffers[0].uri) &&
            !(doc.images ?? Array.Empty<Image>()).Any(i => !string.IsNullOrEmpty(i.uri)),
            "Use a self-contained GLB with embedded buffers and images.");
        var extras = doc.scenes[doc.scene].extras;
        outfit = extras?.companionCloth;
        solver = extras?.companionClothSolver;
        Require(outfit?.version == 1 && solver?.version == 1 && solver.panels?.Length > 0 &&
            solver.capsules?.Length <= 32, "Export the avatar again in Studio to include its cloth constraints.");
        Require(outfit.fabric != "Off", "Enable a fabric in Studio before exporting.");
        Require(doc.nodes?.Length <= 2048, "Unsupported node count.");
        foreach (View v in doc.bufferViews)
            Require(v.buffer == 0 && v.byteOffset >= 0 && v.byteLength > 0 &&
                (long)offset + v.byteOffset + v.byteLength <= bytes.Length, "Invalid buffer view.");
    }

    int I32(int index) => BitConverter.ToInt32(bytes, index);

    int PackedStart(DataRange range, int count, int stride)
    {
        Require(range != null && (uint)range.bufferView < doc.bufferViews.Length, "Missing sparse range.");
        var view = doc.bufferViews[range.bufferView];
        Require(view.byteStride == 0 && range.byteOffset >= 0 &&
            range.byteOffset + (long)count * stride <= view.byteLength, "Invalid sparse range.");
        return offset + view.byteOffset + range.byteOffset;
    }

    // Decode float and normalized integer attributes, including quantized
    // normals. Counts, offset and stride are checked before allocation.
    float[] Values(int accessorIndex, string shape)
    {
        Require((uint)accessorIndex < doc.accessors.Length, "Missing accessor.");
        Accessor a = doc.accessors[accessorIndex];
        Require(a.type == shape && a.count > 0 && a.count <= 2000000, "Unsupported mesh or keyframe layout.");
        int size = shape == "SCALAR" ? 1 : shape == "VEC2" ? 2 : shape == "VEC3" ? 3 : shape == "VEC4" ? 4 : 16;
        int width = a.componentType <= 5121 ? 1 : a.componentType <= 5123 ? 2 : 4;
        // Workshop writes sparse float VEC3 deltas for facial expressions.
        // An omitted base view means zero deltas everywhere except the listed vertices.
        var patch = a.sparse;
        int ids = 0, deltas = 0, indexWidth = 0;
        if (patch != null)
        {
            Require(shape == "VEC3" && a.componentType == 5126 && !a.normalized &&
                patch.count > 0 && patch.count <= a.count && patch.indices != null, "Unsupported sparse attribute.");
            int encoding = patch.indices.componentType;
            Require(encoding == 5121 || encoding == 5123 || encoding == 5125, "Invalid sparse index type.");
            indexWidth = encoding == 5121 ? 1 : encoding == 5123 ? 2 : 4;
            ids = PackedStart(patch.indices, patch.count, indexWidth);
            deltas = PackedStart(patch.values, patch.count, 12);
        }
        Require((uint)a.bufferView < doc.bufferViews.Length ||
            (patch != null && a.bufferView == -1 && a.byteOffset == 0), "Missing base attribute.");
        float[] result = a.bufferView >= 0 ? ReadBase(a, size, width) : new float[a.count * size];
        if (patch != null)
        {
            int previous = -1;
            for (int i = 0; i < patch.count; ++i)
            {
                int p = ids + indexWidth * i;
                int vertex = indexWidth == 1 ? bytes[p] : indexWidth == 2 ? BitConverter.ToUInt16(bytes, p) : I32(p);
                Require(vertex > previous && vertex < a.count, "Invalid sparse vertex order.");
                previous = vertex;
                for (int k = 0; k < 3; ++k)
                {
                    float x = BitConverter.ToSingle(bytes, deltas + i * 12 + k * 4);
                    Require(!float.IsNaN(x) && !float.IsInfinity(x), "Non-finite sparse delta.");
                    result[vertex * 3 + k] = x;
                }
            }
        }
        return result;
    }

    float[] ReadBase(Accessor a, int size, int width)
    {
        View v = doc.bufferViews[a.bufferView];
        int stride = v.byteStride == 0 ? size * width : v.byteStride;
        Require(stride >= size * width && a.byteOffset >= 0 &&
            a.byteOffset + (long)(a.count - 1) * stride + size * width <= v.byteLength, "Invalid accessor range.");
        float[] result = new float[a.count * size];
        int start = offset + v.byteOffset + a.byteOffset;
        for (int i = 0; i < a.count; ++i)
        for (int k = 0; k < size; ++k)
        {
            int p = start + i * stride + k * width;
            float x;
            switch (a.componentType)
            {
                case 5120: x = (sbyte)bytes[p] / (a.normalized ? 127f : 1); break;
                case 5121: x = bytes[p] / (a.normalized ? 255f : 1); break;
                case 5122: x = BitConverter.ToInt16(bytes, p) / (a.normalized ? 32767f : 1); break;
                case 5123: x = BitConverter.ToUInt16(bytes, p) / (a.normalized ? 65535f : 1); break;
                case 5125: x = BitConverter.ToUInt32(bytes, p); break;
                case 5126: x = BitConverter.ToSingle(bytes, p); break;
                default: throw new InvalidDataException("Unsupported component type.");
            }
            Require(!float.IsNaN(x) && !float.IsInfinity(x), "Non-finite mesh or animation value.");
            result[i * size + k] = x;
        }
        return result;
    }

    int[] TriangleIndices(Primitive p, int count, bool rigid)
    {
        // The Workshop emits unindexed TRIANGLES for extruded star charms.
        if (rigid && p.indices == -1)
        {
            Require(count > 0 && count % 3 == 0, "Incomplete attachment triangle.");
            return Enumerable.Range(0, count).ToArray();
        }
        float[] raw = Values(p.indices, "SCALAR");
        Require(raw.Length % 3 == 0 && raw.All(v => v >= 0 && v < count && v == (int)v), "Invalid triangle index.");
        return raw.Select(v => (int)v).ToArray();
    }

    // Reflect X to convert glTF's right-handed space to Unity throughout:
    // vertices, winding, inverse bind matrices, node transforms and animation.
    static Vector3 Vector(float[] xyz, int i = 0) => new Vector3(-xyz[i], xyz[i + 1], xyz[i + 2]);
    Vector3[] Vectors(int index)
    {
        float[] values = Values(index, "VEC3");
        var vectors = new Vector3[values.Length / 3];
        for (int i = 0; i < vectors.Length; i++) vectors[i] = Vector(values, 3 * i);
        return vectors;
    }

    void Skeleton()
    {
        transforms = new Transform[doc.nodes.Length];
        for (int i = 0; i < doc.nodes.Length; i++)
        {
            var n = doc.nodes[i];
            Require(n.matrix == null && !(n.name ?? "").Contains("/"), "Only Studio TRS nodes are supported.");
            var t = transforms[i] = new GameObject(string.IsNullOrEmpty(n.name) ? "Node " + i : n.name).transform;
            t.SetParent(root.transform, false);
            if (n.translation != null) t.localPosition = Vector(n.translation);
            if (n.scale != null) t.localScale = new Vector3(n.scale[0], n.scale[1], n.scale[2]);
            var q = n.rotation;
            if (q != null) t.localRotation = new Quaternion(q[0], -q[1], -q[2], q[3]).normalized;
            joints[t.name] = t;
        }
        for (int i = 0; i < doc.nodes.Length; ++i)
            foreach (int child in doc.nodes[i].children ?? Array.Empty<int>())
            {
                Require(transforms[child].parent == root.transform && !transforms[i].IsChildOf(transforms[child]),
                    "Invalid skeleton hierarchy.");
                transforms[child].SetParent(transforms[i], false);
            }
        Require(joints.ContainsKey("Hips"), "Missing Studio hips.");
    }

    CapsuleCollider[] Body()
    {
        var result = new List<CapsuleCollider>();
        foreach (var c in solver.capsules)
        {
            if (!joints.TryGetValue(c.start, out var a) || !joints.TryGetValue(c.end, out var b)) continue;
            Require(c.radius > 0 && c.radius <= .5f, "Invalid body capsule.");
            Transform pivot = a;
            while (!b.IsChildOf(pivot)) pivot = pivot.parent;
            Vector3 start = pivot.InverseTransformPoint(a.position), end = pivot.InverseTransformPoint(b.position);
            if ((end - start).sqrMagnitude < 1e-8f) continue;
            var o = new GameObject("Cloth contact " + c.end);
            o.transform.SetParent(pivot, false);
            o.transform.localPosition = (start + end) * .5f;
            o.transform.localRotation = Quaternion.FromToRotation(Vector3.up, end - start);
            var capsule = o.AddComponent<CapsuleCollider>();
            capsule.radius = c.radius * .74f;
            capsule.height = Vector3.Distance(start, end) + capsule.radius * 2;
            capsule.isTrigger = true;
            result.Add(capsule);
        }
        return result.ToArray();
    }

    Texture2D ImageAsset(int index)
    {
        if (images.TryGetValue(index, out var existing)) return existing;
        View v = doc.bufferViews[doc.images[index].bufferView];
        var pixels = new byte[v.byteLength];
        Array.Copy(bytes, offset + v.byteOffset, pixels, 0, pixels.Length);
        // Preserve the compressed source instead of serializing a large
        // uncompressed project texture. Unity handles target-specific uploads.
        Require(pixels.Length >= 8 && ((pixels[0] == 137 && pixels[1] == 80 && pixels[2] == 78 && pixels[3] == 71)
            || (pixels[0] == 255 && pixels[1] == 216)), "Expected an embedded PNG or JPEG.");
        string path = folder + "/Albedo " + index + (pixels[0] == 137 ? ".png" : ".jpg");
        File.WriteAllBytes(path, pixels);
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceSynchronousImport);
        var importer = (TextureImporter)AssetImporter.GetAtPath(path);
        importer.maxTextureSize = 4096;
        importer.SaveAndReimport();
        var map = AssetDatabase.LoadAssetAtPath<Texture2D>(path);
        Require(map != null, "Could not decode the embedded texture.");
        images[index] = map;
        return map;
    }

    Material MaterialAsset(int index, Color tint)
    {
        if (materials.TryGetValue(index, out var existing)) return existing;
        var surface = doc.materials[index];
        string pipeline = GraphicsSettings.currentRenderPipeline?.GetType().Name ?? "";
        string shader = pipeline.Contains("Universal") ? "Universal Render Pipeline/Lit" :
            pipeline.Contains("HDRender") ? "HDRP/Lit" : "Standard";
        var lit = Shader.Find(shader);
        Require(lit != null, "Missing Unity shader " + shader);
        var mat = new Material(lit) { name = surface.name ?? "Fabric " + index };
        assets.Add((mat, "Surface " + index + ".mat"));
        var pbr = surface.pbrMetallicRoughness;
        if (pbr.baseColorTexture != null) mat.mainTexture = ImageAsset(doc.textures[pbr.baseColorTexture.index].source);
        var f = pbr.baseColorFactor;
        var baseColor = f == null ? Color.white : new Color(f[0], f[1], f[2], f[3]);
        // Standard and Lit do not multiply vertex colours. Keep the detailed
        // colours on the mesh and give untextured hair and lashes their mean tint.
        mat.color = (pbr.baseColorTexture == null ? baseColor * tint : baseColor).gamma;
        if (mat.HasProperty("_Metallic")) mat.SetFloat("_Metallic", pbr.metallicFactor);
        if (mat.HasProperty("_Smoothness")) mat.SetFloat("_Smoothness", 1 - pbr.roughnessFactor);
        if (mat.HasProperty("_Glossiness")) mat.SetFloat("_Glossiness", 1 - pbr.roughnessFactor);
        if (surface.doubleSided && mat.HasProperty("_Cull")) mat.SetFloat("_Cull", (float)CullMode.Off);
        if (surface.alphaMode == "MASK")
        {
            if (mat.HasProperty("_Mode")) mat.SetFloat("_Mode", 1);
            if (mat.HasProperty("_AlphaClip")) mat.SetFloat("_AlphaClip", 1);
            if (mat.HasProperty("_Cutoff")) mat.SetFloat("_Cutoff", surface.alphaCutoff);
            mat.EnableKeyword("_ALPHATEST_ON");
            mat.renderQueue = (int)RenderQueue.AlphaTest;
        }
        materials[index] = mat;
        return mat;
    }

    SkinnedMeshRenderer SkinMesh(int index)
    {
        Node node = doc.nodes[index];
        Geometry source = doc.meshes[node.mesh];
        Require(source.primitives.Length == 1 && source.primitives[0].mode == 4, "Use Studio triangle meshes.");
        var p = source.primitives[0];
        var attr = p.attributes;
        var vertices = Vectors(attr.POSITION);
        var normals = Vectors(attr.NORMAL);
        var mesh = new Mesh { name = node.name };
        assets.Add((mesh, "Mesh " + index + ".asset"));
        if (vertices.Length > 65535) mesh.indexFormat = IndexFormat.UInt32;
        mesh.vertices = vertices;
        mesh.normals = normals;
        int[] triangles = TriangleIndices(p, vertices.Length, node.skin == -1);
        for (int i = 0; i < triangles.Length; i += 3)
            (triangles[i], triangles[i + 1]) = (triangles[i + 1], triangles[i]);
        mesh.triangles = triangles;
        if (attr.TEXCOORD_0 >= 0)
        {
            var coords = Values(attr.TEXCOORD_0, "VEC2");
            var uv = new Vector2[vertices.Length];
            for (int i = 0; i < vertices.Length; ++i) uv[i] = new Vector2(coords[2 * i], 1 - coords[2 * i + 1]);
            mesh.uv = uv;
        }

        Color tint = Color.white;
        if (attr.COLOR_0 >= 0)
        {
            int size = doc.accessors[attr.COLOR_0].type == "VEC3" ? 3 : 4;
            var channels = Values(attr.COLOR_0, size == 3 ? "VEC3" : "VEC4");
            Require(channels.Length == vertices.Length * size, "Invalid vertex colours.");
            var colors = new Color[vertices.Length];
            tint = Color.clear;
            for (int i = 0; i < vertices.Length; ++i)
            {
                int v = size * i;
                colors[i] = new Color(channels[v], channels[v + 1], channels[v + 2], size == 4 ? channels[v + 3] : 1);
                tint += colors[i];
            }
            tint /= vertices.Length;
            mesh.colors = colors;
        }
        var material = MaterialAsset(p.material, tint);
        var owner = transforms[index].gameObject;
        if (node.skin < 0)
        {
            // Scalp roots, earrings and charms move with their parent bone.
            // They require no skin and must never become cloth particles.
            Require(attr.JOINTS_0 < 0 && attr.WEIGHTS_0 < 0 && p.targets == null, "Missing skin for a deforming mesh.");
            owner.AddComponent<MeshFilter>().sharedMesh = mesh;
            owner.AddComponent<MeshRenderer>().sharedMaterial = material;
            return null;
        }
        Skin skin = doc.skins[node.skin];
        float[] bind = Values(skin.inverseBindMatrices, "MAT4");
        var inverse = new Matrix4x4[skin.joints.Length];
        var reflection = Matrix4x4.Scale(new Vector3(-1, 1, 1));
        for (int i = 0; i < inverse.Length; ++i)
        {
            var matrix = new Matrix4x4();
            for (int k = 0; k < 16; ++k) matrix[k] = bind[i * 16 + k];
            inverse[i] = reflection * matrix * reflection;
        }
        mesh.bindposes = inverse;
        float[] ids = Values(attr.JOINTS_0, "VEC4"), weights = Values(attr.WEIGHTS_0, "VEC4");
        Require(ids.All(i => i >= 0 && i < inverse.Length && i == (int)i), "Invalid skin joint.");
        var bones = new BoneWeight[vertices.Length];
        for (int i = 0; i < bones.Length; i++)
        {
            int k = i * 4;
            // Unity's legacy four-influence array expects descending weights.
            // Studio can split the largest weight to add a secondary joint.
            for (int a = k + 1; a < k + 4; a++)
            for (int b = a; b > k && weights[b] > weights[b - 1]; b--)
            {
                (weights[b], weights[b - 1]) = (weights[b - 1], weights[b]);
                (ids[b], ids[b - 1]) = (ids[b - 1], ids[b]);
            }
            bones[i] = new BoneWeight {
                boneIndex0 = (int)ids[k], boneIndex1 = (int)ids[k+1], boneIndex2 = (int)ids[k+2], boneIndex3 = (int)ids[k+3],
                weight0 = weights[k], weight1 = weights[k+1], weight2 = weights[k+2], weight3 = weights[k+3]
            };
        }
        mesh.boneWeights = bones;

        // Leave expressions editable. Discard only recorded garment frames.
        if (p.targets != null && source.extras?.targetNames != null)
        {
            Require(source.extras.targetNames.Length == p.targets.Length, "Missing blend shapes.");
            for (int i = 0; i < p.targets.Length; ++i)
            {
                string shape = source.extras.targetNames[i];
                if (shape.StartsWith("Cloth_", StringComparison.Ordinal)) continue;
                var target = p.targets[i];
                if (target.POSITION < 0) continue;
                Require(doc.accessors[target.POSITION].count == vertices.Length &&
                    (target.NORMAL < 0 || doc.accessors[target.NORMAL].count == vertices.Length), "Invalid shape dimensions.");
                mesh.AddBlendShapeFrame(shape, 100, Vectors(target.POSITION), target.NORMAL >= 0 ? Vectors(target.NORMAL) : null, null);
            }
        }
        mesh.RecalculateBounds();
        var renderer = transforms[index].gameObject.AddComponent<SkinnedMeshRenderer>();
        renderer.sharedMesh = mesh;
        renderer.bones = skin.joints.Select(i => transforms[i]).ToArray();
        renderer.rootBone = root.transform;
        renderer.quality = SkinQuality.Bone4;
        renderer.sharedMaterial = material;
        renderer.updateWhenOffscreen = true;
        return renderer;
    }

    // A capsule overlapping an attachment at rest can push even a pinned
    // cuff away from its adjoining hand. Fit each radius to the imported
    // anchor positions while preserving the axis between the two joints.
    void FitContacts(Transform skin, Vector3[] bind, List<int> first, List<float> mobility)
    {
        foreach (var capsule in colliders)
        {
            Matrix4x4 local = capsule.transform.worldToLocalMatrix * skin.localToWorldMatrix;
            float half = capsule.height * .5f - capsule.radius;
            float radius = capsule.radius;
            for (int i = 0; i < mobility.Count; ++i)
            {
                if (mobility[i] > 0) continue;
                Vector3 p = local.MultiplyPoint3x4(bind[first[i]]);
                p.y -= Mathf.Clamp(p.y, -half, half);
                radius = Mathf.Min(radius, p.magnitude * .75f);
            }
            capsule.radius = Mathf.Max(.001f, radius);
            capsule.height = 2 * (half + capsule.radius);
        }
    }

    void Dress(SkinnedMeshRenderer renderer, Node node, Panels panel)
    {
        var fabric = outfit.fabric == "Denim" ? solver.fabrics.Denim :
            outfit.fabric == "Silk" ? solver.fabrics.Silk : solver.fabrics.Cotton;
        bool cape = panel.columns > 0;
        float travel = Mathf.Clamp(panel.travel, 0, cape ? 1.5f : .05f);
        var vertices = renderer.sharedMesh.vertices;
        Require(panel.particleByVertex.Length == vertices.Length, "Garment vertex order changed since export.");
        var borders = new HashSet<int>(node.extras?.scanPins ?? Array.Empty<int>());
        // Unity creates one particle per distinct bind vertex, in first
        // occurrence order. Pin coincident vertices if any copy is pinned.
        var welded = new Dictionary<Vector3, int>();
        var first = new List<int>();
        var mobility = new List<float>();
        for (int i = 0; i < vertices.Length; i++)
        {
            float mass = panel.inverseMass[panel.particleByVertex[i]];
            Require(mass >= 0 && mass <= 1, "Invalid garment mobility.");
            if (borders.Contains(i)) mass = 0;
            Vector3 point = vertices[i];
            if (welded.TryGetValue(point, out int id)) mobility[id] = Mathf.Min(mass, mobility[id]);
            else
            {
                welded.Add(point, first.Count);
                first.Add(i);
                mobility.Add(mass);
            }
        }
        // Cloth reports positions after skinning. Check the mapping against
        // Unity's own rest-pose skin before authoring the distance constraints.
        var pose = new Mesh();
        renderer.BakeMesh(pose);
        var bind = pose.vertices;
        Object.DestroyImmediate(pose);
        FitContacts(renderer.transform, bind, first, mobility);
        var cloth = renderer.gameObject.AddComponent<Cloth>();
        var constraints = cloth.coefficients;
        var particles = cloth.vertices;
        Require(particles.Length == first.Count && constraints.Length == particles.Length, "Unexpected Unity cloth topology.");
        for (int i = 0; i < particles.Length; ++i)
        {
            Require((bind[first[i]] - particles[i]).sqrMagnitude < 1e-8f, "Unexpected Unity cloth particle order.");
            constraints[i].maxDistance = travel * mobility[i];
            constraints[i].collisionSphereDistance = float.MaxValue;
        }
        cloth.coefficients = constraints;
        cloth.useGravity = true;
        cloth.useTethers = true;
        cloth.stretchingStiffness = Mathf.Clamp01(fabric.stretch);
        cloth.bendingStiffness = Mathf.Clamp01(fabric.bend);
        cloth.damping = Mathf.Clamp(2 * (1 - fabric.drag), .02f, .6f);
        cloth.worldVelocityScale = .3f;
        cloth.worldAccelerationScale = .7f;
        cloth.clothSolverFrequency = cape ? 120 : 80;
        cloth.externalAcceleration = new Vector3(-1, 0, -.42f) * Mathf.Clamp(fabric.pressure * outfit.breeze / 100, 0, 25);
        cloth.capsuleColliders = colliders;
        cloth.enableContinuousCollision = true;
        cloth.useVirtualParticles = 1f;
        if (panel.selfCollisionDistance > 0)
        {
            cloth.selfCollisionDistance = Mathf.Clamp(panel.selfCollisionDistance, .001f, .02f);
            cloth.selfCollisionStiffness = .65f;
            cloth.SetSelfAndInterCollisionIndices(ContactSamples(particles, cloth.selfCollisionDistance));
        }
    }

    // Keep neighbouring samples outside the repulsion radius at rest. This
    // avoids stretching tightly tessellated cuffs and welded seams on load.
    static List<uint> ContactSamples(Vector3[] particles, float distance)
    {
        float spacing = distance * 1.1f;
        var selected = new List<uint>();
        var grid = new Dictionary<Vector3Int, List<Vector3>>();
        for (int i = 0; i < particles.Length; ++i)
        {
            Vector3 p = particles[i];
            var cell = Vector3Int.FloorToInt(p / spacing);
            bool near = false;
            for (int x = -1; x <= 1 && !near; ++x)
            for (int y = -1; y <= 1 && !near; ++y)
            for (int z = -1; z <= 1 && !near; ++z)
                if (grid.TryGetValue(cell + new Vector3Int(x, y, z), out var neighbours))
                    foreach (var q in neighbours)
                        if ((q - p).sqrMagnitude < spacing * spacing) { near = true; break; }
            if (near) continue;
            if (!grid.TryGetValue(cell, out var bucket)) grid.Add(cell, bucket = new List<Vector3>());
            bucket.Add(p);
            selected.Add((uint)i);
        }
        return selected;
    }

    AnimationClip Motion(Take take, int index)
    {
        var clip = new AnimationClip { name = take.name ?? "Motion", frameRate = 60 };
        assets.Add((clip, "Motion " + index + ".anim"));
        foreach (var channel in take.channels)
        {
            string target = channel.target.path;
            bool weights = target == "weights";
            bool rotation = target == "rotation";
            string property = rotation ? "localRotation" : target == "translation" ? "localPosition" : "localScale";
            var sampler = take.samplers[channel.sampler];
            Require(string.IsNullOrEmpty(sampler.interpolation) || sampler.interpolation == "LINEAR",
                "Only Studio linear tracks are supported.");
            int node = channel.target.node;
            var names = weights ? doc.meshes[doc.nodes[node].mesh].extras?.targetNames : null;
            if (weights && (names == null || names.All(name => name.StartsWith("Cloth_", StringComparison.Ordinal)))) continue;
            float[] times = Values(sampler.input, "SCALAR");
            float[] values = Values(sampler.output, weights ? "SCALAR" : rotation ? "VEC4" : "VEC3");
            string path = AnimationUtility.CalculateTransformPath(transforms[node], root.transform);
            int n = weights ? names.Length : rotation ? 4 : 3;
            Require(values.Length == (long)times.Length * n, "Invalid animation dimensions.");
            for (int i = 1; i < times.Length; ++i)
                Require(times[i] > times[i - 1], "Invalid animation sample times.");
            for (int axis = 0; axis < n; ++axis)
            {
                if (weights && names[axis].StartsWith("Cloth_", StringComparison.Ordinal)) continue;
                bool reflect = (rotation && (axis == 1 || axis == 2)) || (axis == 0 && target == "translation");
                float factor = weights ? 100 : reflect ? -1 : 1;
                var keys = new Keyframe[times.Length];
                for (int i = 0; i < times.Length; ++i)
                {
                    int k = i * n + axis;
                    float incoming = i > 0 ? (values[k] - values[k - n]) / (times[i] - times[i - 1]) : 0;
                    float outgoing = i + 1 < times.Length ? (values[k + n] - values[k]) / (times[i + 1] - times[i]) : 0;
                    keys[i] = new Keyframe(times[i], values[k] * factor, incoming * factor, outgoing * factor);
                }
                if (weights) clip.SetCurve(path, typeof(SkinnedMeshRenderer), "blendShape." + names[axis], new AnimationCurve(keys));
                else clip.SetCurve(path, typeof(Transform), property + "." + "xyzw"[axis], new AnimationCurve(keys));
            }
        }
        clip.EnsureQuaternionContinuity();
        return clip;
    }

    string Save(string folderName)
    {
        root = new GameObject("Companion avatar");
        try
        {
            string guid = AssetDatabase.CreateFolder("Assets", folderName);
            folder = AssetDatabase.GUIDToAssetPath(guid);
            Require(!string.IsNullOrEmpty(folder), "Could not create an avatar folder.");
            if (!string.IsNullOrEmpty(doc.asset?.copyright))
            {
                string credit = folder + "/Attribution.txt";
                File.WriteAllText(credit, doc.asset.copyright);
                AssetDatabase.ImportAsset(credit, ImportAssetOptions.ForceSynchronousImport);
            }
            Skeleton();
            colliders = Body();
            int count = 0;
            for (int i = 0; i < doc.nodes.Length; i++)
            {
                var node = doc.nodes[i];
                if (node.mesh < 0) continue;
                var renderer = SkinMesh(i);
                var panel = solver.panels.FirstOrDefault(p => p.node == node.name);
                if (panel == null) continue;
                Require(renderer != null, "A garment must have a skin.");
                Dress(renderer, node, panel);
                count++;
            }
            Require(count == solver.panels.Length, "Missing Studio garments.");
            var clips = (doc.animations ?? Array.Empty<Take>()).Select(Motion).ToArray();
            foreach (var asset in assets)
                AssetDatabase.CreateAsset(asset.asset, folder + "/" + asset.file);
            if (clips.Length > 0)
            {
                var animator = root.AddComponent<Animator>();
                animator.runtimeAnimatorController = AnimatorController.CreateAnimatorControllerAtPathWithClip(
                    folder + "/Motion.controller", clips[0]);
                animator.cullingMode = AnimatorCullingMode.AlwaysAnimate;
                animator.applyRootMotion = false;
            }
            string path = folder + "/Avatar.prefab";
            PrefabUtility.SaveAsPrefabAsset(root, path, out bool success);
            Require(success, "Could not write the avatar prefab.");
            return path;
        }
        catch
        {
            if (!string.IsNullOrEmpty(folder)) AssetDatabase.DeleteAsset(folder);
            throw;
        }
        finally
        {
            Object.DestroyImmediate(root);
            foreach (var a in assets)
                if (a.asset && !EditorUtility.IsPersistent(a.asset)) Object.DestroyImmediate(a.asset);
        }
    }
}
#endif
