using System.Numerics;
using Armory.Core;

namespace Armory.Core.Tests;

// Shapes made in code for the 3D preview tests and the viewer's picture: never a customer or team
// CAD file. Units are meters, as SolidWorks gives them; Y is up, as in SolidWorks.
internal static class PreviewMeshSamples
{
    // A simple bracket: a base plate, an upright, a gusset between them, and a round boss on the
    // base (the boss has smooth normals, the rest hard edges).
    internal static PreviewMeshBuilder Bracket()
    {
        var builder = new PreviewMeshBuilder();
        builder.Add(Box(new(0, 0, 0), new(0.080f, 0.006f, 0.040f)));
        builder.Add(Box(new(0, 0.006f, 0), new(0.006f, 0.056f, 0.040f)));
        builder.Add(Gusset(0.006f, 0.006f, 0.017f, 0.023f, 0.030f));
        var (boss, normals) = Cylinder(new(0.050f, 0.006f, 0.020f), 0.009f, 0.010f, 32);
        builder.Add(boss, normals);
        return builder;
    }

    internal static PreviewMesh BracketMesh() => Bracket().Build()!;

    // Twelve triangles, outward and counterclockwise seen from outside, no normals (face normals).
    internal static float[] Box(Vector3 a, Vector3 b)
    {
        Vector3[] c =
        [
            new(a.X, a.Y, a.Z), new(b.X, a.Y, a.Z), new(b.X, b.Y, a.Z), new(a.X, b.Y, a.Z),
            new(a.X, a.Y, b.Z), new(b.X, a.Y, b.Z), new(b.X, b.Y, b.Z), new(a.X, b.Y, b.Z),
        ];
        int[][] quads = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [3, 7, 6, 2], [0, 4, 7, 3], [1, 2, 6, 5]];
        var list = new List<float>();
        foreach (var q in quads)
        {
            Tri(list, c[q[0]], c[q[1]], c[q[2]]);
            Tri(list, c[q[0]], c[q[2]], c[q[3]]);
        }
        return list.ToArray();
    }

    // A right triangle in the X-Y plane (legs along +X and +Y from the corner), extruded along Z.
    private static float[] Gusset(float x, float y, float z0, float z1, float leg)
    {
        Vector3 a0 = new(x, y, z0), b0 = new(x + leg, y, z0), c0 = new(x, y + leg, z0);
        Vector3 a1 = new(x, y, z1), b1 = new(x + leg, y, z1), c1 = new(x, y + leg, z1);
        var list = new List<float>();
        Tri(list, a0, c0, b0);
        Tri(list, a1, b1, c1);
        Quad(list, b0, c0, c1, b1);
        Quad(list, a0, b0, b1, a1);
        Quad(list, a0, a1, c1, c0);
        return list.ToArray();
    }

    // A capped cylinder standing on Y, with smooth side normals and flat caps.
    internal static (float[] Triangles, float[] Normals) Cylinder(Vector3 bottom, float radius, float height, int segments)
    {
        var t = new List<float>();
        var n = new List<float>();
        var top = bottom + new Vector3(0, height, 0);
        for (var i = 0; i < segments; i++)
        {
            var a0 = 2 * MathF.PI * i / segments;
            var a1 = 2 * MathF.PI * ((i + 1) % segments) / segments;
            Vector3 d0 = new(MathF.Cos(a0), 0, -MathF.Sin(a0)), d1 = new(MathF.Cos(a1), 0, -MathF.Sin(a1));
            Vector3 p0 = bottom + d0 * radius, p1 = bottom + d1 * radius, q0 = top + d0 * radius, q1 = top + d1 * radius;
            Corner(t, n, p0, d0); Corner(t, n, p1, d1); Corner(t, n, q1, d1);
            Corner(t, n, p0, d0); Corner(t, n, q1, d1); Corner(t, n, q0, d0);
            var up = Vector3.UnitY;
            Corner(t, n, top, up); Corner(t, n, q0, up); Corner(t, n, q1, up);
            var down = -Vector3.UnitY;
            Corner(t, n, bottom, down); Corner(t, n, p1, down); Corner(t, n, p0, down);
        }
        return (t.ToArray(), n.ToArray());
    }

    private static void Corner(List<float> t, List<float> n, Vector3 p, Vector3 normal)
    {
        t.Add(p.X); t.Add(p.Y); t.Add(p.Z);
        n.Add(normal.X); n.Add(normal.Y); n.Add(normal.Z);
    }

    private static void Quad(List<float> list, Vector3 a, Vector3 b, Vector3 c, Vector3 d)
    {
        Tri(list, a, b, c);
        Tri(list, a, c, d);
    }

    private static void Tri(List<float> list, Vector3 a, Vector3 b, Vector3 c)
    {
        foreach (var p in new[] { a, b, c }) { list.Add(p.X); list.Add(p.Y); list.Add(p.Z); }
    }
}
