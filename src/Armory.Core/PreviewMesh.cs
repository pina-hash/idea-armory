using System.Buffers.Binary;
using System.IO.Compression;
using System.Numerics;

namespace Armory.Core;

// A part's or an assembly's shape, small enough to turn in the window (docs/agent/research/
// 3d-previews-2026-12.md). Pure code: no disk, no SolidWorks, no UI. The SolidWorks link fills a
// PreviewMeshBuilder with the triangles SolidWorks tessellated, the codec writes the result as one
// ".armesh" blob, and the window's viewer (wwwroot/viewer3d.js) reads the same bytes.
//
// The shape is kept the way a GPU draws it: positions quantized to 16 bits inside the bounding
// box, normals as three signed bytes, and a triangle index list. Vertices that land on the same
// quantized position with the same normal are welded, so smooth surfaces share their vertices and
// hard edges keep theirs.
public sealed class PreviewMesh
{
    internal PreviewMesh(ushort[] positions, sbyte[] normals, uint[] indices, Vector3 min, Vector3 max, bool truncated)
    {
        Positions = positions;
        Normals = normals;
        Indices = indices;
        Min = min;
        Max = max;
        Truncated = truncated;
    }

    // Three per vertex, 0 to 65535 across the box from Min to Max.
    public ushort[] Positions { get; }
    // Three per vertex, -127 to 127 for -1 to 1.
    public sbyte[] Normals { get; }
    // Three per triangle, each under VertexCount.
    public uint[] Indices { get; }
    public Vector3 Min { get; }
    public Vector3 Max { get; }
    // More triangles were offered than the cap allowed: this is a simplified shape.
    public bool Truncated { get; }
    public int VertexCount => Positions.Length / 3;
    public int TriangleCount => Indices.Length / 3;

    // One vertex's position in the model's own units (meters from SolidWorks).
    public Vector3 Position(int vertex)
    {
        var extent = Max - Min;
        return new Vector3(
            Min.X + Positions[vertex * 3] / 65535f * extent.X,
            Min.Y + Positions[vertex * 3 + 1] / 65535f * extent.Y,
            Min.Z + Positions[vertex * 3 + 2] / 65535f * extent.Z);
    }

    public Vector3 Normal(int vertex) => new(Normals[vertex * 3] / 127f, Normals[vertex * 3 + 1] / 127f, Normals[vertex * 3 + 2] / 127f);
}

// How big a shape may be. Lab PCs are modest: 150,000 triangles draw at full frame rate on
// integrated graphics, and a shape that size encodes to about 1.5 MB.
public sealed record PreviewMeshLimits(int MaxTriangles = 150_000, int MaxVertices = 450_000, int MaxEncodedBytes = 8 * 1024 * 1024)
{
    public static PreviewMeshLimits Default { get; } = new();
}

// Collects triangles (nine floats each, with an optional normal per corner) and builds a
// PreviewMesh. Past the triangle cap a source is sampled evenly, never cut off at one end, and
// the result says it is simplified. Triangles with a corner that isn't a finite number, or with
// no area, are dropped.
public sealed class PreviewMeshBuilder
{
    private readonly int maxTriangles;
    private readonly List<float> positions = [];
    private readonly List<float> normals = [];

    public PreviewMeshBuilder(int maxTriangles = 150_000)
    {
        ArgumentOutOfRangeException.ThrowIfLessThan(maxTriangles, 1);
        this.maxTriangles = maxTriangles;
    }

    public int Triangles => positions.Count / 9;
    public bool Truncated { get; private set; }
    public bool Full => Triangles >= maxTriangles;

    // triangles: x,y,z for each corner, nine per triangle. cornerNormals: the same layout, or empty
    // (each triangle then takes its face normal). transform: where these triangles sit in the whole
    // (an assembly component's placement), applied to positions and, rotated only, to normals.
    // Returns false once the cap is full (the caller can stop asking for more).
    public bool Add(ReadOnlySpan<float> triangles, ReadOnlySpan<float> cornerNormals = default, Matrix4x4? transform = null)
    {
        if (triangles.Length % 9 != 0) throw new FormatException("Triangles come nine numbers at a time.");
        if (!cornerNormals.IsEmpty && cornerNormals.Length != triangles.Length) throw new FormatException("Each corner needs one normal.");
        var count = triangles.Length / 9;
        var room = maxTriangles - Triangles;
        if (count == 0) return room > 0;
        if (room <= 0) { Truncated = true; return false; }
        var take = Math.Min(count, room);
        if (take < count) Truncated = true;
        for (var sample = 0; sample < take; sample++)
        {
            // Evenly spread over the source when it doesn't all fit.
            var t = take == count ? sample : (int)(sample * (long)count / take);
            AddOne(triangles.Slice(t * 9, 9), cornerNormals.IsEmpty ? default : cornerNormals.Slice(t * 9, 9), transform);
        }
        return Triangles < maxTriangles;
    }

    private void AddOne(ReadOnlySpan<float> t, ReadOnlySpan<float> n, Matrix4x4? transform)
    {
        Span<Vector3> p = stackalloc Vector3[3];
        for (var i = 0; i < 3; i++)
        {
            var v = new Vector3(t[i * 3], t[i * 3 + 1], t[i * 3 + 2]);
            if (transform is { } m) v = Vector3.Transform(v, m);
            if (!float.IsFinite(v.X) || !float.IsFinite(v.Y) || !float.IsFinite(v.Z)) return;
            p[i] = v;
        }
        var cross = Vector3.Cross(p[1] - p[0], p[2] - p[0]);
        var area = cross.Length();
        if (!(area > 0) || !float.IsFinite(area)) return;
        var face = cross / area;
        for (var i = 0; i < 3; i++)
        {
            positions.Add(p[i].X); positions.Add(p[i].Y); positions.Add(p[i].Z);
            var normal = face;
            if (!n.IsEmpty)
            {
                var given = new Vector3(n[i * 3], n[i * 3 + 1], n[i * 3 + 2]);
                if (transform is { } m) given = Vector3.TransformNormal(given, m);
                var length = given.Length();
                if (length > 1e-6f && float.IsFinite(length)) normal = given / length;
            }
            normals.Add(normal.X); normals.Add(normal.Y); normals.Add(normal.Z);
        }
    }

    // The welded, quantized shape; null when nothing with area was added.
    public PreviewMesh? Build()
    {
        var corners = positions.Count / 3;
        if (corners == 0) return null;
        var min = new Vector3(float.MaxValue);
        var max = new Vector3(float.MinValue);
        for (var i = 0; i < corners; i++)
        {
            var v = new Vector3(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]);
            min = Vector3.Min(min, v);
            max = Vector3.Max(max, v);
        }
        var extent = max - min;
        var welded = new Dictionary<(ushort, ushort, ushort, sbyte, sbyte, sbyte), uint>();
        var outPositions = new List<ushort>();
        var outNormals = new List<sbyte>();
        var indices = new List<uint>(corners);
        Span<uint> tri = stackalloc uint[3];
        for (var c = 0; c < corners; c += 3)
        {
            for (var k = 0; k < 3; k++)
            {
                var i = c + k;
                var key = (Quantize(positions[i * 3], min.X, extent.X), Quantize(positions[i * 3 + 1], min.Y, extent.Y), Quantize(positions[i * 3 + 2], min.Z, extent.Z),
                    Snorm(normals[i * 3]), Snorm(normals[i * 3 + 1]), Snorm(normals[i * 3 + 2]));
                if (!welded.TryGetValue(key, out var index))
                {
                    index = (uint)welded.Count;
                    welded.Add(key, index);
                    outPositions.Add(key.Item1); outPositions.Add(key.Item2); outPositions.Add(key.Item3);
                    outNormals.Add(key.Item4); outNormals.Add(key.Item5); outNormals.Add(key.Item6);
                }
                tri[k] = index;
            }
            // Two corners on one quantized point: no area left to draw.
            if (SamePoint(outPositions, tri[0], tri[1]) || SamePoint(outPositions, tri[1], tri[2]) || SamePoint(outPositions, tri[0], tri[2])) continue;
            indices.Add(tri[0]); indices.Add(tri[1]); indices.Add(tri[2]);
        }
        if (indices.Count == 0) return null;
        return new PreviewMesh(outPositions.ToArray(), outNormals.ToArray(), indices.ToArray(), min, max, Truncated);
    }

    private static bool SamePoint(List<ushort> p, uint a, uint b)
        => p[(int)a * 3] == p[(int)b * 3] && p[(int)a * 3 + 1] == p[(int)b * 3 + 1] && p[(int)a * 3 + 2] == p[(int)b * 3 + 2];

    internal static ushort Quantize(float value, float min, float extent)
        => extent > 0 ? (ushort)Math.Clamp(MathF.Round((value - min) / extent * 65535f), 0, 65535) : (ushort)0;

    internal static sbyte Snorm(float value) => (sbyte)Math.Clamp(MathF.Round(value * 127f), -127, 127);
}

// The ".armesh" blob: a 64-byte header, then the body (deflated unless the flag says otherwise).
//
//   0  "ARMESH" + format version (u16, 1)
//   8  flags (u32): 1 body deflated (raw deflate), 2 simplified (truncated), 4 indices are u32
//  12  vertex count (u32)          16  triangle count (u32)
//  20  min x, y, z (f32)           32  max x, y, z (f32)
//  44  stored body length (u32)    48  FNV-1a 32 of the uncompressed body (u32)
//  52  zero to 64
//
// Body: positions (u16 x3 per vertex), normals (i8 x3 per vertex), zero padding to 4 bytes,
// indices (u16 or u32 x3 per triangle). All little endian. The window's viewer reads the same
// layout (wwwroot/viewer3d.js, decode); change both together.
public static class PreviewMeshCodec
{
    public const string Extension = ".armesh";
    public const int HeaderBytes = 64;
    public const ushort Version = 1;
    public const uint FlagDeflated = 1, FlagTruncated = 2, FlagIndices32 = 4;
    private static ReadOnlySpan<byte> Magic => "ARMESH"u8;

    public static byte[] Encode(PreviewMesh mesh, bool deflate = true)
    {
        ArgumentNullException.ThrowIfNull(mesh);
        var wide = mesh.VertexCount > 65535;
        var body = Body(mesh, wide);
        var stored = deflate ? Deflate(body) : body;
        var flags = (deflate ? FlagDeflated : 0) | (mesh.Truncated ? FlagTruncated : 0) | (wide ? FlagIndices32 : 0);
        var output = new byte[HeaderBytes + stored.Length];
        var h = output.AsSpan();
        Magic.CopyTo(h);
        BinaryPrimitives.WriteUInt16LittleEndian(h[6..], Version);
        BinaryPrimitives.WriteUInt32LittleEndian(h[8..], flags);
        BinaryPrimitives.WriteUInt32LittleEndian(h[12..], (uint)mesh.VertexCount);
        BinaryPrimitives.WriteUInt32LittleEndian(h[16..], (uint)mesh.TriangleCount);
        WriteVector(h[20..], mesh.Min);
        WriteVector(h[32..], mesh.Max);
        BinaryPrimitives.WriteUInt32LittleEndian(h[44..], (uint)stored.Length);
        BinaryPrimitives.WriteUInt32LittleEndian(h[48..], Fnv1a(body));
        stored.CopyTo(output, HeaderBytes);
        return output;
    }

    // The shape in a blob, or null with the reason: anything malformed, inconsistent or over the
    // limits is refused, never half read.
    public static PreviewMesh? Decode(ReadOnlySpan<byte> blob, PreviewMeshLimits? limits, out string? problem)
    {
        limits ??= PreviewMeshLimits.Default;
        problem = null;
        try
        {
            if (blob.Length < HeaderBytes || !blob[..6].SequenceEqual(Magic)) return Refuse("not a 3D preview", out problem);
            if (blob.Length > limits.MaxEncodedBytes) return Refuse("too big", out problem);
            if (BinaryPrimitives.ReadUInt16LittleEndian(blob[6..]) != Version) return Refuse("an unknown version", out problem);
            var flags = BinaryPrimitives.ReadUInt32LittleEndian(blob[8..]);
            if ((flags & ~(FlagDeflated | FlagTruncated | FlagIndices32)) != 0) return Refuse("unknown flags", out problem);
            var vertices = BinaryPrimitives.ReadUInt32LittleEndian(blob[12..]);
            var triangles = BinaryPrimitives.ReadUInt32LittleEndian(blob[16..]);
            if (vertices == 0 || triangles == 0 || vertices > (uint)limits.MaxVertices || triangles > (uint)limits.MaxTriangles) return Refuse("a vertex or triangle count out of range", out problem);
            var wide = (flags & FlagIndices32) != 0;
            if (!wide && vertices > 65536) return Refuse("16-bit indices for too many vertices", out problem);
            var min = ReadVector(blob[20..]);
            var max = ReadVector(blob[32..]);
            if (!Finite(min) || !Finite(max) || min.X > max.X || min.Y > max.Y || min.Z > max.Z) return Refuse("a bad bounding box", out problem);
            var storedLength = BinaryPrimitives.ReadUInt32LittleEndian(blob[44..]);
            if (storedLength != blob.Length - HeaderBytes) return Refuse("a body of the wrong length", out problem);
            for (var i = 52; i < HeaderBytes; i++) if (blob[i] != 0) return Refuse("a damaged header", out problem);
            var bodyLength = BodyLength((int)vertices, (int)triangles, wide);
            var stored = blob[HeaderBytes..];
            byte[] body;
            if ((flags & FlagDeflated) != 0)
            {
                body = Inflate(stored, bodyLength) ?? [];
                if (body.Length != bodyLength) return Refuse("a body that doesn't inflate to its size", out problem);
            }
            else
            {
                if (stored.Length != bodyLength) return Refuse("a body of the wrong size", out problem);
                body = stored.ToArray();
            }
            if (Fnv1a(body) != BinaryPrimitives.ReadUInt32LittleEndian(blob[48..])) return Refuse("a damaged body", out problem);
            var v = (int)vertices;
            var t = (int)triangles;
            var positions = new ushort[v * 3];
            for (var i = 0; i < positions.Length; i++) positions[i] = BinaryPrimitives.ReadUInt16LittleEndian(body.AsSpan(i * 2));
            var normals = new sbyte[v * 3];
            var at = v * 6;
            for (var i = 0; i < normals.Length; i++) normals[i] = (sbyte)body[at + i];
            at = Align4(v * 9);
            var indices = new uint[t * 3];
            for (var i = 0; i < indices.Length; i++)
            {
                var index = wide ? BinaryPrimitives.ReadUInt32LittleEndian(body.AsSpan(at + i * 4)) : BinaryPrimitives.ReadUInt16LittleEndian(body.AsSpan(at + i * 2));
                if (index >= vertices) return Refuse("an index past the last vertex", out problem);
                indices[i] = index;
            }
            return new PreviewMesh(positions, normals, indices, min, max, (flags & FlagTruncated) != 0);
        }
        catch (Exception error) when (error is InvalidDataException or ArgumentOutOfRangeException or IndexOutOfRangeException)
        {
            return Refuse("unreadable", out problem);
        }
    }

    internal static int BodyLength(int vertices, int triangles, bool wide) => Align4(vertices * 9) + triangles * 3 * (wide ? 4 : 2);

    private static byte[] Body(PreviewMesh mesh, bool wide)
    {
        var v = mesh.VertexCount;
        var body = new byte[BodyLength(v, mesh.TriangleCount, wide)];
        var span = body.AsSpan();
        for (var i = 0; i < mesh.Positions.Length; i++) BinaryPrimitives.WriteUInt16LittleEndian(span[(i * 2)..], mesh.Positions[i]);
        for (var i = 0; i < mesh.Normals.Length; i++) body[v * 6 + i] = (byte)mesh.Normals[i];
        var at = Align4(v * 9);
        for (var i = 0; i < mesh.Indices.Length; i++)
        {
            if (wide) BinaryPrimitives.WriteUInt32LittleEndian(span[(at + i * 4)..], mesh.Indices[i]);
            else BinaryPrimitives.WriteUInt16LittleEndian(span[(at + i * 2)..], (ushort)mesh.Indices[i]);
        }
        return body;
    }

    private static int Align4(int n) => (n + 3) & ~3;

    private static byte[] Deflate(byte[] body)
    {
        using var output = new MemoryStream();
        using (var deflate = new DeflateStream(output, CompressionLevel.Optimal, leaveOpen: true)) deflate.Write(body);
        return output.ToArray();
    }

    // Never inflates past the size the header promised (a small blob can't claim a huge body).
    private static byte[]? Inflate(ReadOnlySpan<byte> stored, int expected)
    {
        using var input = new MemoryStream(stored.ToArray());
        using var inflate = new DeflateStream(input, CompressionMode.Decompress);
        var body = new byte[expected];
        var read = 0;
        while (read < expected)
        {
            var n = inflate.Read(body, read, expected - read);
            if (n == 0) return null;
            read += n;
        }
        // Anything after the promised size is a damaged or padded body.
        return inflate.ReadByte() == -1 ? body : null;
    }

    internal static uint Fnv1a(ReadOnlySpan<byte> data)
    {
        var hash = 2166136261u;
        foreach (var b in data) hash = (hash ^ b) * 16777619u;
        return hash;
    }

    private static void WriteVector(Span<byte> at, Vector3 v)
    {
        BinaryPrimitives.WriteSingleLittleEndian(at, v.X);
        BinaryPrimitives.WriteSingleLittleEndian(at[4..], v.Y);
        BinaryPrimitives.WriteSingleLittleEndian(at[8..], v.Z);
    }

    private static Vector3 ReadVector(ReadOnlySpan<byte> at) => new(
        BinaryPrimitives.ReadSingleLittleEndian(at), BinaryPrimitives.ReadSingleLittleEndian(at[4..]), BinaryPrimitives.ReadSingleLittleEndian(at[8..]));

    private static bool Finite(Vector3 v) => float.IsFinite(v.X) && float.IsFinite(v.Y) && float.IsFinite(v.Z);

    private static PreviewMesh? Refuse(string why, out string? problem)
    {
        problem = why;
        return null;
    }
}
