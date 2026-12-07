using System.Numerics;
using Armory.Core;

namespace Armory.SolidWorks.Tests;

// The 3D preview's capture (MeshCapture, MeshPreviews) and its sidecar store (PreviewMeshStore),
// against plain objects that answer SolidWorks' member names: Com calls by name through
// Type.InvokeMember, which reaches these exactly as it reaches SolidWorks' IDispatch. Shapes are
// made in code; no customer or team CAD is used.
public sealed class MeshCaptureTests : IDisposable
{
    private readonly string root = Path.Combine(Path.GetTempPath(), "armory-mesh-" + Guid.NewGuid().ToString("N"));

    public MeshCaptureTests() => Directory.CreateDirectory(root);

    public void Dispose()
    {
        try { Directory.Delete(root, true); } catch (IOException) { }
    }

    // One unit cube corner at the origin, twelve triangles (as float[], the way a SAFEARRAY of R4 arrives).
    private static float[] Cube(float size = 0.01f)
    {
        Vector3[] c = [new(0, 0, 0), new(size, 0, 0), new(size, size, 0), new(0, size, 0), new(0, 0, size), new(size, 0, size), new(size, size, size), new(0, size, size)];
        int[][] quads = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [3, 7, 6, 2], [0, 4, 7, 3], [1, 2, 6, 5]];
        var list = new List<float>();
        foreach (var q in quads)
            foreach (var i in new[] { q[0], q[1], q[2], q[0], q[2], q[3] }) { list.Add(c[i].X); list.Add(c[i].Y); list.Add(c[i].Z); }
        return list.ToArray();
    }

    // IPartDoc's two calls.
    public sealed class FakePart(object? triangles, object? normals = null)
    {
        public int Calls;
        public object? GetTessTriangles(bool noConversion) { Calls++; return triangles; }
        public object? GetTessNorms() => normals;
        public new int GetType() => 1;
    }

    public sealed class FakeTransform(double[] data)
    {
        public object ArrayData => data;
    }

    // IComponent2: its own tessellation (lightweight), or none and a part document (resolved).
    public sealed class FakeComponent(object? triangles, double[]? placement = null, FakePart? model = null, bool suppressed = false, bool hidden = false, object[]? children = null)
    {
        public object? GetTessTriangles(bool noConversion) => triangles;
        public object? GetTessNorms() => null;
        public bool IsSuppressed() => suppressed;
        public bool IsHidden(bool considerSuppressed) => hidden;
        public object[] GetChildren() => children ?? [];
        public object? GetModelDoc2() => model;
        public object? Transform2 => placement is null ? null : new FakeTransform(placement);
    }

    public sealed class FakeAssembly(params object[] components)
    {
        public object[] GetComponents(bool topLevelOnly) => components;
    }

    // Moved 1 m along X, no turn, scale 1 (IMathTransform.ArrayData's 16 numbers).
    private static double[] MovedX(double x) => [1, 0, 0, 0, 1, 0, 0, 0, 1, x, 0, 0, 1, 0, 0, 0];

    private static PreviewMesh? Capture(object doc, int type, MeshCaptureOptions? options = null) =>
        MeshCapture.Capture(doc, type, options ?? new MeshCaptureOptions(), () => TimeSpan.Zero, out _);

    [Fact]
    public void A_part_is_one_call_for_its_triangles_and_one_for_its_normals()
    {
        var part = new FakePart(Cube());
        var mesh = Capture(part, MeshCapture.PartType);
        Assert.NotNull(mesh);
        Assert.Equal(12, mesh.TriangleCount);
        Assert.Equal(1, part.Calls);
        Assert.Equal(new Vector3(0.01f), mesh.Max);

        // Doubles convert too; nothing, or a broken array, is no shape (and says why).
        Assert.NotNull(Capture(new FakePart(Array.ConvertAll(Cube(), f => (double)f)), MeshCapture.PartType));
        Assert.Null(MeshCapture.Capture(new FakePart(null), MeshCapture.PartType, new MeshCaptureOptions(), () => TimeSpan.Zero, out var why));
        Assert.NotNull(why);
        Assert.Null(Capture(new FakePart(new float[10]), MeshCapture.PartType));
        Assert.Null(MeshCapture.Capture(new FakePart(Cube()), 3, new MeshCaptureOptions(), () => TimeSpan.Zero, out var drawing));
        Assert.Equal("only parts and assemblies have a 3D preview", drawing);
    }

    [Fact]
    public void An_assembly_places_each_shown_part_and_skips_the_rest()
    {
        var lightweight = new FakeComponent(Cube(), MovedX(1));
        // Resolved: no triangles of its own, so its part's, in the part's space, placed.
        var resolved = new FakeComponent(null, MovedX(2), model: new FakePart(Cube()));
        var suppressed = new FakeComponent(Cube(), MovedX(50), suppressed: true);
        var hidden = new FakeComponent(Cube(), MovedX(60), hidden: true);
        var subassembly = new FakeComponent(Cube(), MovedX(70), children: [new object()]);
        var mesh = Capture(new FakeAssembly(lightweight, resolved, suppressed, hidden, subassembly), MeshCapture.AssemblyType);
        Assert.NotNull(mesh);
        Assert.Equal(24, mesh.TriangleCount);
        Assert.Equal(1f, mesh.Min.X, 0.0001f);
        Assert.Equal(2.01f, mesh.Max.X, 0.0001f);
        Assert.False(mesh.Truncated);

        // Lab step M2 may find a component's own triangles already placed: then they aren't moved again.
        var unplaced = Capture(new FakeAssembly(lightweight), MeshCapture.AssemblyType, new MeshCaptureOptions { PlaceComponents = false });
        Assert.Equal(0f, unplaced!.Min.X, 0.0001f);
    }

    [Fact]
    public void Components_past_the_triangle_cap_make_a_simplified_shape()
    {
        var parts = Enumerable.Range(0, 4).Select(i => (object)new FakeComponent(Cube(), MovedX(i))).ToArray();
        var capped = Capture(new FakeAssembly(parts), MeshCapture.AssemblyType, new MeshCaptureOptions { MaxTriangles = 24 });
        Assert.NotNull(capped);
        Assert.Equal(24, capped.TriangleCount);
        Assert.True(capped.Truncated);
        // Exactly full with nothing left over is the whole shape.
        var exact = Capture(new FakeAssembly(parts[..2]), MeshCapture.AssemblyType, new MeshCaptureOptions { MaxTriangles = 24 });
        Assert.False(exact!.Truncated);
    }

    [Fact]
    public void An_assembly_over_its_time_budget_is_given_up()
    {
        var parts = Enumerable.Range(0, 3).Select(i => (object)new FakeComponent(Cube(), MovedX(i))).ToArray();
        var calls = 0;
        var mesh = MeshCapture.Capture(new FakeAssembly(parts), MeshCapture.AssemblyType, new MeshCaptureOptions { Budget = TimeSpan.FromSeconds(1) },
            () => TimeSpan.FromSeconds(calls++), out var why);
        Assert.Null(mesh);
        Assert.Equal("the assembly took too long", why);
    }

    [Fact]
    public void A_placement_reads_rotation_translation_and_scale()
    {
        Assert.Null(MeshCapture.FromArrayData([1, 2, 3]));
        Assert.Null(MeshCapture.FromArrayData([1, 0, 0, 0, 1, 0, 0, 0, 1, double.NaN, 0, 0, 1]));
        var m = MeshCapture.FromArrayData([0, 1, 0, -1, 0, 0, 0, 0, 1, 5, 0, 0, 2])!.Value;
        // (1,0,0) turned to (0,1,0), doubled, moved 5 along X.
        var p = Vector3.Transform(Vector3.UnitX, m);
        Assert.Equal(5f, p.X, 0.0001f);
        Assert.Equal(2f, p.Y, 0.0001f);
    }

    [Fact]
    public void The_store_keeps_a_shape_by_content_and_never_in_the_project()
    {
        var file = Path.Combine(root, "Robot", "Plate.SLDPRT");
        Directory.CreateDirectory(Path.GetDirectoryName(file)!);
        File.WriteAllBytes(file, [1, 2, 3, 4]);
        var store = new PreviewMeshStore(root);
        Assert.Equal(Path.Combine(root, ".armory", "previews"), store.Folder);
        var hash = PreviewMeshStore.HashOf(file)!;
        Assert.True(PreviewMeshStore.IsHash(hash));
        Assert.Null(store.ForFile(file));

        var builder = new PreviewMeshBuilder();
        builder.Add(Cube());
        var blob = PreviewMeshCodec.Encode(builder.Build()!);
        Assert.True(store.Put(hash, blob));
        Assert.Equal(blob, store.ForFile(file));
        // Nothing beside the file; one blob in .armory\previews.
        Assert.Single(Directory.GetFiles(Path.GetDirectoryName(file)!));
        Assert.Single(Directory.GetFiles(store.Folder));

        // A copy with the same bytes has the same shape; the file changed has none.
        var copy = Path.Combine(root, "Robot", "Copy.SLDPRT");
        File.Copy(file, copy);
        Assert.Equal(blob, store.ForFile(copy));
        File.WriteAllBytes(file, [9, 9, 9, 9, 9]);
        Assert.Null(store.ForFile(file));

        // Refused: not a hash, not a 3D preview, over the cap.
        Assert.False(store.Put("../../escape", blob));
        Assert.False(store.Put(hash.ToLowerInvariant(), blob));
        Assert.False(store.Put(hash, [1, 2, 3]));
        Assert.False(store.Put(hash, new byte[PreviewMeshLimits.Default.MaxEncodedBytes + 1]));

        // A damaged blob on disk is removed, never served.
        File.WriteAllBytes(store.PathOf(hash), [0x41, 0x52, 0x4D]);
        Assert.Null(store.Get(hash));
        Assert.False(File.Exists(store.PathOf(hash)));
    }

    [Fact]
    public void The_store_stays_under_its_cap_by_removing_the_least_recently_read()
    {
        var builder = new PreviewMeshBuilder();
        builder.Add(Cube());
        var blob = PreviewMeshCodec.Encode(builder.Build()!);
        var store = new PreviewMeshStore(root, maxFolderBytes: blob.Length * 2L);
        var hashes = Enumerable.Range(0, 3).Select(i => new string((char)('A' + i), 64)).ToArray();
        Assert.True(store.Put(hashes[0], blob));
        File.SetLastWriteTimeUtc(store.PathOf(hashes[0]), DateTime.UtcNow.AddMinutes(-10));
        Assert.True(store.Put(hashes[1], blob));
        File.SetLastWriteTimeUtc(store.PathOf(hashes[1]), DateTime.UtcNow.AddMinutes(-5));
        // Reading the oldest makes it the newest.
        Assert.NotNull(store.Get(hashes[0]));
        Assert.True(store.Put(hashes[2], blob));
        Assert.True(File.Exists(store.PathOf(hashes[0])));
        Assert.False(File.Exists(store.PathOf(hashes[1])));
        Assert.True(File.Exists(store.PathOf(hashes[2])));
    }

    [Fact]
    public async Task A_capture_writes_its_sidecar_off_the_thread_and_logs_each_file_once()
    {
        var file = Path.Combine(root, "Plate.SLDPRT");
        File.WriteAllBytes(file, [5, 6, 7]);
        var lines = new List<string>();
        var previews = new MeshPreviews(new MeshCaptureOptions(), line => { lock (lines) lines.Add(line); });
        Assert.True(previews.Capture(new FakePart(Cube()), MeshCapture.PartType, file, root, null));
        await previews.LastWrite;
        Assert.NotNull(new PreviewMeshStore(root).ForFile(file));
        Assert.Contains(lines, l => l.StartsWith("3d preview: kept for", StringComparison.Ordinal));

        // A failure falls back quietly: false, one log line however often it happens.
        var empty = new FakePart(null);
        Assert.False(previews.Capture(empty, MeshCapture.PartType, file, root, null));
        Assert.False(previews.Capture(empty, MeshCapture.PartType, file, root, null));
        Assert.Single(lines, l => l.StartsWith("3d preview: none for", StringComparison.Ordinal));

        // SolidWorks refusing a call is a fallback too, never an exception into the link.
        Assert.False(previews.Capture(new object(), MeshCapture.PartType, Path.Combine(root, "Other.SLDPRT"), root, null));
    }
}
