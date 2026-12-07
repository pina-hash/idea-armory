using System.Buffers.Binary;
using System.Numerics;
using Armory.Core;

namespace Armory.Core.Tests;

// The 3D preview's shape and its ".armesh" blob (PreviewMesh.cs): what goes in comes back out
// within the quantization step, the caps hold and say so, and every malformed blob is refused.
public sealed class PreviewMeshTests
{
    private static PreviewMesh Cube(float size = 1f)
    {
        var builder = new PreviewMeshBuilder();
        builder.Add(PreviewMeshSamples.Box(Vector3.Zero, new Vector3(size)));
        return builder.Build()!;
    }

    private static void AssertSame(PreviewMesh expected, PreviewMesh actual)
    {
        Assert.Equal(expected.Positions, actual.Positions);
        Assert.Equal(expected.Normals, actual.Normals);
        Assert.Equal(expected.Indices, actual.Indices);
        Assert.Equal(expected.Min, actual.Min);
        Assert.Equal(expected.Max, actual.Max);
        Assert.Equal(expected.Truncated, actual.Truncated);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void A_shape_round_trips_through_the_blob(bool deflate)
    {
        var mesh = PreviewMeshSamples.BracketMesh();
        var blob = PreviewMeshCodec.Encode(mesh, deflate);
        var back = PreviewMeshCodec.Decode(blob, null, out var problem);
        Assert.Null(problem);
        Assert.NotNull(back);
        AssertSame(mesh, back);
        Assert.Equal(deflate, (BinaryPrimitives.ReadUInt32LittleEndian(blob.AsSpan(8)) & PreviewMeshCodec.FlagDeflated) != 0);
    }

    [Fact]
    public void Positions_come_back_within_one_quantization_step()
    {
        var input = PreviewMeshSamples.Box(new Vector3(-0.02f, 0.01f, 0.003f), new Vector3(0.07f, 0.05f, 0.04f));
        var builder = new PreviewMeshBuilder();
        builder.Add(input);
        var mesh = PreviewMeshCodec.Decode(PreviewMeshCodec.Encode(builder.Build()!), null, out _)!;
        var step = (mesh.Max - mesh.Min) / 65535f;
        Assert.Equal(new Vector3(-0.02f, 0.01f, 0.003f), mesh.Min);
        Assert.Equal(new Vector3(0.07f, 0.05f, 0.04f), mesh.Max);
        for (var i = 0; i < input.Length / 3; i++)
        {
            var p = new Vector3(input[i * 3], input[i * 3 + 1], input[i * 3 + 2]);
            Assert.Contains(Enumerable.Range(0, mesh.VertexCount), v =>
            {
                var d = Vector3.Abs(mesh.Position(v) - p);
                return d.X <= step.X && d.Y <= step.Y && d.Z <= step.Z;
            });
        }
    }

    [Fact]
    public void Hard_edges_keep_their_own_vertices_and_smooth_ones_are_welded()
    {
        // A cube: 6 faces x 4 corners, each corner of a face with its own normal.
        var cube = Cube();
        Assert.Equal(12, cube.TriangleCount);
        Assert.Equal(24, cube.VertexCount);
        Assert.All(Enumerable.Range(0, cube.VertexCount), v => Assert.Equal(1f, cube.Normal(v).Length(), 0.02f));

        // A smooth cylinder side shares each vertex between neighbors: 2 per segment plus 2 caps.
        var builder = new PreviewMeshBuilder();
        var (triangles, normals) = PreviewMeshSamples.Cylinder(Vector3.Zero, 1, 2, 16);
        builder.Add(triangles, normals);
        var cylinder = builder.Build()!;
        Assert.Equal(16 * 4, cylinder.TriangleCount);
        Assert.Equal(16 * 2 + (16 * 2 + 2), cylinder.VertexCount);
    }

    [Fact]
    public void The_triangle_cap_samples_evenly_and_says_the_shape_is_simplified()
    {
        // 100 thin triangles in a row along X: a capped shape still spans the whole row.
        var row = new float[100 * 9];
        for (var i = 0; i < 100; i++)
        {
            row[i * 9] = i; row[i * 9 + 3] = i + 0.5f; row[i * 9 + 6] = i; row[i * 9 + 7] = 1;
        }
        var builder = new PreviewMeshBuilder(maxTriangles: 10);
        Assert.False(builder.Add(row));
        Assert.True(builder.Truncated);
        Assert.True(builder.Full);
        Assert.False(builder.Add(row));
        var mesh = builder.Build()!;
        Assert.Equal(10, mesh.TriangleCount);
        Assert.True(mesh.Truncated);
        Assert.True(mesh.Max.X >= 90, "Sampling reached the far end of the source.");
        var decoded = PreviewMeshCodec.Decode(PreviewMeshCodec.Encode(mesh), null, out _)!;
        Assert.True(decoded.Truncated);

        // Under the cap nothing is simplified.
        var roomy = new PreviewMeshBuilder(maxTriangles: 100);
        Assert.False(roomy.Add(row));
        Assert.False(roomy.Truncated);
        Assert.False(roomy.Build()!.Truncated);
    }

    [Fact]
    public void Triangles_with_no_area_or_bad_numbers_are_dropped()
    {
        var builder = new PreviewMeshBuilder();
        builder.Add([0, 0, 0, 1, 0, 0, 2, 0, 0]);                       // collinear
        builder.Add([0, 0, 0, float.NaN, 0, 0, 0, 1, 0]);               // not a number
        builder.Add([0, 0, 0, float.PositiveInfinity, 0, 0, 0, 1, 0]);  // infinite
        Assert.Null(builder.Build());
        builder.Add([0, 0, 0, 1, 0, 0, 0, 1, 0], [0, 0, 0, float.NaN, 0, 0, 0, 0, 5]);
        var mesh = builder.Build()!;
        Assert.Equal(1, mesh.TriangleCount);
        // A zero or broken normal falls back to the face normal; a long one is made unit length.
        Assert.Equal(new Vector3(0, 0, 1), mesh.Normal(0));
        Assert.Equal(new Vector3(0, 0, 1), mesh.Normal(1));
        Assert.Equal(new Vector3(0, 0, 1), mesh.Normal(2));
        Assert.Throws<FormatException>(() => builder.Add([0, 0, 0, 1]));
        Assert.Throws<FormatException>(() => builder.Add([0, 0, 0, 1, 0, 0, 0, 1, 0], [0, 0, 1]));
        Assert.Throws<ArgumentOutOfRangeException>(() => new PreviewMeshBuilder(0));
    }

    [Fact]
    public void A_placement_moves_positions_and_turns_normals()
    {
        var builder = new PreviewMeshBuilder();
        var turn = Matrix4x4.CreateRotationY(MathF.PI / 2) * Matrix4x4.CreateTranslation(10, 0, 0);
        builder.Add([0, 0, 0, 1, 0, 0, 0, 1, 0], [0, 0, 1, 0, 0, 1, 0, 0, 1], turn);
        var mesh = builder.Build()!;
        Assert.Equal(10, mesh.Min.X, 0.001f);
        var n = mesh.Normal(0);
        Assert.Equal(1, n.X, 0.02f);
        Assert.Equal(0, n.Z, 0.02f);
    }

    [Fact]
    public void Many_vertices_use_32_bit_indices()
    {
        // 30,000 separate triangles: 90,000 vertices, past 16 bits.
        var builder = new PreviewMeshBuilder();
        var t = new float[30_000 * 9];
        for (var i = 0; i < 30_000; i++)
        {
            var x = i % 200; var y = i / 200;
            t[i * 9] = x; t[i * 9 + 1] = y; t[i * 9 + 3] = x + 0.5f; t[i * 9 + 4] = y; t[i * 9 + 6] = x; t[i * 9 + 7] = y + 0.5f;
        }
        builder.Add(t);
        var mesh = builder.Build()!;
        Assert.Equal(90_000, mesh.VertexCount);
        var blob = PreviewMeshCodec.Encode(mesh);
        Assert.NotEqual(0u, BinaryPrimitives.ReadUInt32LittleEndian(blob.AsSpan(8)) & PreviewMeshCodec.FlagIndices32);
        AssertSame(mesh, PreviewMeshCodec.Decode(blob, null, out _)!);
    }

    [Fact]
    public void Malformed_blobs_are_refused_with_a_reason()
    {
        var good = PreviewMeshCodec.Encode(Cube(), deflate: false);
        var packed = PreviewMeshCodec.Encode(Cube());
        Assert.NotNull(PreviewMeshCodec.Decode(good, null, out _));

        static byte[] Change(byte[] blob, Action<byte[]> change)
        {
            var copy = (byte[])blob.Clone();
            change(copy);
            return copy;
        }

        var cases = new (string Name, byte[] Blob)[]
        {
            ("empty", []),
            ("short header", good[..40]),
            ("wrong magic", Change(good, b => b[0] = (byte)'X')),
            ("next version", Change(good, b => b[6] = 2)),
            ("unknown flag", Change(good, b => b[8] |= 8)),
            ("no vertices", Change(good, b => BinaryPrimitives.WriteUInt32LittleEndian(b.AsSpan(12), 0))),
            ("too many triangles", Change(good, b => BinaryPrimitives.WriteUInt32LittleEndian(b.AsSpan(16), 10_000_000))),
            ("vertex count lies", Change(good, b => BinaryPrimitives.WriteUInt32LittleEndian(b.AsSpan(12), 25))),
            ("16-bit indices for 70,000 vertices", Change(good, b => BinaryPrimitives.WriteUInt32LittleEndian(b.AsSpan(12), 70_000))),
            ("box inside out", Change(good, b => BinaryPrimitives.WriteSingleLittleEndian(b.AsSpan(20), 5f))),
            ("box not a number", Change(good, b => BinaryPrimitives.WriteSingleLittleEndian(b.AsSpan(32), float.NaN))),
            ("stored length lies", Change(good, b => BinaryPrimitives.WriteUInt32LittleEndian(b.AsSpan(44), 3))),
            ("reserved bytes used", Change(good, b => b[60] = 1)),
            ("cut short", good[..^4]),
            ("body byte flipped", Change(good, b => b[^1] ^= 0x40)),
            ("index past the last vertex", Reindexed(good)),
            ("deflate garbage", Change(packed, b => { for (var i = PreviewMeshCodec.HeaderBytes; i < b.Length; i++) b[i] = 0xFF; })),
            ("deflated body too long", Padded(packed)),
            ("flag says deflated but it isn't", Change(good, b => b[8] |= (byte)PreviewMeshCodec.FlagDeflated)),
        };
        foreach (var (name, blob) in cases)
        {
            Assert.True(PreviewMeshCodec.Decode(blob, null, out var problem) is null, name + " was accepted");
            Assert.False(string.IsNullOrEmpty(problem), name + " gave no reason");
        }

        // Over a caller's own limits.
        Assert.Null(PreviewMeshCodec.Decode(good, new PreviewMeshLimits(MaxTriangles: 11), out var tooMany));
        Assert.NotNull(tooMany);
        Assert.Null(PreviewMeshCodec.Decode(good, new PreviewMeshLimits(MaxEncodedBytes: 100), out var tooBig));
        Assert.Equal("too big", tooBig);
    }

    // An undeflated cube whose last index points past the 24 vertices, with its checksum fixed so
    // only the index check can catch it.
    private static byte[] Reindexed(byte[] good)
    {
        var copy = (byte[])good.Clone();
        BinaryPrimitives.WriteUInt16LittleEndian(copy.AsSpan(copy.Length - 2), 24);
        BinaryPrimitives.WriteUInt32LittleEndian(copy.AsSpan(48), PreviewMeshCodec.Fnv1a(copy.AsSpan(PreviewMeshCodec.HeaderBytes)));
        return copy;
    }

    // A deflated body that inflates past the promised size: a body of two cubes under one cube's header.
    private static byte[] Padded(byte[] packed)
    {
        var plain = PreviewMeshCodec.Encode(Cube(), deflate: false);
        var body = plain[PreviewMeshCodec.HeaderBytes..];
        using var output = new MemoryStream();
        using (var deflate = new System.IO.Compression.DeflateStream(output, System.IO.Compression.CompressionLevel.Optimal, leaveOpen: true))
        {
            deflate.Write(body);
            deflate.Write(body);
        }
        var stored = output.ToArray();
        var blob = new byte[PreviewMeshCodec.HeaderBytes + stored.Length];
        packed.AsSpan(0, PreviewMeshCodec.HeaderBytes).CopyTo(blob);
        BinaryPrimitives.WriteUInt32LittleEndian(blob.AsSpan(44), (uint)stored.Length);
        stored.CopyTo(blob, PreviewMeshCodec.HeaderBytes);
        return blob;
    }

    // The bracket the window's viewer is pictured with (docs/agent/screens/3d-preview-2026-12/,
    // tests/Armory.Agent.Tests/Previews/check-3d-viewer.mjs) is this code's own output. Set
    // ARMORY_UPDATE_PREVIEW_GOLDENS=1 to write it again.
    [Fact]
    public void The_viewer_sample_is_the_bracket_this_code_makes()
    {
        var root = new DirectoryInfo(AppContext.BaseDirectory);
        while (root != null && !File.Exists(Path.Combine(root.FullName, "Armory.sln"))) root = root.Parent;
        Assert.NotNull(root);
        var golden = Path.Combine(root.FullName, "tests", "Armory.Agent.Tests", "Previews", "Golden", "bracket.armesh");
        var mesh = PreviewMeshSamples.BracketMesh();
        if (Environment.GetEnvironmentVariable("ARMORY_UPDATE_PREVIEW_GOLDENS") == "1") File.WriteAllBytes(golden, PreviewMeshCodec.Encode(mesh));
        Assert.True(File.Exists(golden), "Missing golden: bracket.armesh");
        var back = PreviewMeshCodec.Decode(File.ReadAllBytes(golden), null, out var problem);
        Assert.Null(problem);
        AssertSame(mesh, back!);
        Assert.Equal(PreviewMeshSamples.Bracket().Triangles, mesh.TriangleCount);
    }
}
