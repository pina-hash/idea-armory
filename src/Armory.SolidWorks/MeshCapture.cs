using System.Numerics;
using Armory.Core;

namespace Armory.SolidWorks;

// How the 3D preview asks SolidWorks for a shape (docs/agent/research/3d-previews-2026-12.md).
public sealed record MeshCaptureOptions
{
    // The triangle cap: past it each source is sampled evenly and the shape says it is simplified.
    public int MaxTriangles { get; init; } = PreviewMeshLimits.Default.MaxTriangles;
    // The most time all the calls for one document may take; an assembly past it is given up.
    public TimeSpan Budget { get; init; } = TimeSpan.FromSeconds(4);
    // Each call allowed this long while SolidWorks says it is busy (the message filter's Hurry),
    // so a busy SolidWorks never holds the link's thread: the preview just waits for the next save.
    public TimeSpan CallLimit { get; init; } = TimeSpan.FromMilliseconds(500);
    // How long SolidWorks must be quiet (no event from it) after a save before Armory asks.
    public TimeSpan IdleDelay { get; init; } = TimeSpan.FromSeconds(4);
    // REASONED, lab step M2: IComponent2.GetTessTriangles gives a component's triangles in the
    // component's own space, so its Transform2 places them in the assembly. If the lab shows they
    // come already placed, this is false.
    public bool PlaceComponents { get; init; } = true;
}

// The tessellation SolidWorks already made for its own display, asked for by name over IDispatch
// (never an interop assembly): IPartDoc.GetTessTriangles(true) and GetTessNorms for a part, one
// call each for the whole part, and the same two calls on each IComponent2 of an assembly
// (IAssemblyDoc.GetComponents(false)), placed by the component's Transform2. Every reference
// received is released. Runs on the link's thread only.
internal static class MeshCapture
{
    internal const int PartType = 1, AssemblyType = 2;

    internal static PreviewMesh? Capture(object doc, int docType, MeshCaptureOptions options, Func<TimeSpan> elapsed, out string? why)
    {
        why = null;
        var builder = new PreviewMeshBuilder(options.MaxTriangles);
        switch (docType)
        {
            case PartType:
                if (!AddTessellation(doc, builder, null)) { why = "SolidWorks gave no triangles for the part"; return null; }
                break;
            case AssemblyType:
                var components = Com.Objects(Com.Call(doc, "GetComponents", false));
                try
                {
                    var stoppedEarly = false;
                    for (var i = 0; i < components.Length; i++)
                    {
                        var component = components[i];
                        if (elapsed() > options.Budget) { why = "the assembly took too long"; return null; }
                        if (builder.Full) { stoppedEarly = i < components.Length; break; }
                        if (Com.Call(component, "IsSuppressed") is true) continue;
                        if (Com.Call(component, "IsHidden", true) is true) continue;
                        // A subassembly's parts are listed on their own (GetComponents(false)).
                        var children = Com.Objects(Com.Call(component, "GetChildren"));
                        var isSubassembly = children.Length > 0;
                        Com.Release(children);
                        if (isSubassembly) continue;
                        AddComponent(component, builder, options);
                    }
                    // Components past the cap still count: the shape says it is simplified.
                    if (stoppedEarly) builder.Add(new float[9]);
                }
                finally { Com.Release(components); }
                break;
            default:
                why = "only parts and assemblies have a 3D preview";
                return null;
        }
        if (elapsed() > options.Budget) { why = "SolidWorks took too long"; return null; }
        var mesh = builder.Build();
        if (mesh is null) why = "SolidWorks gave no triangles";
        return mesh;
    }

    // A lightweight component answers for itself; a resolved one may answer nothing, and then
    // its part document does, in the part's own space, placed by the component's Transform2.
    private static void AddComponent(object component, PreviewMeshBuilder builder, MeshCaptureOptions options)
    {
        var placement = Placement(component);
        if (AddTessellation(component, builder, options.PlaceComponents ? placement : null)) return;
        var model = Com.Call(component, "GetModelDoc2");
        try
        {
            if (model is not null && Com.Call(model, "GetType") is PartType) AddTessellation(model, builder, placement);
        }
        finally { Com.Release(model); }
    }

    private static bool AddTessellation(object source, PreviewMeshBuilder builder, Matrix4x4? placement)
    {
        var triangles = Floats(Com.Call(source, "GetTessTriangles", true));
        if (triangles.Length == 0 || triangles.Length % 9 != 0) return false;
        var normals = Floats(Com.Call(source, "GetTessNorms"));
        builder.Add(triangles, normals.Length == triangles.Length ? normals : default, placement);
        return true;
    }

    // A VARIANT array of numbers (SAFEARRAY of R4 marshals as float[]; anything else converted).
    internal static float[] Floats(object? value) => value switch
    {
        float[] floats => floats,
        double[] doubles => Array.ConvertAll(doubles, d => (float)d),
        object[] items => Array.ConvertAll(items, i => i is IConvertible c ? c.ToSingle(System.Globalization.CultureInfo.InvariantCulture) : float.NaN),
        _ => [],
    };

    // IMathTransform.ArrayData: a 3x3 rotation (rows), a translation, then a scale (13 used of 16),
    // applied to a row vector the way System.Numerics does.
    internal static Matrix4x4? Placement(object component)
    {
        var transform = Com.Get(component, "Transform2");
        if (transform is null) return null;
        try
        {
            var d = Com.Get(transform, "ArrayData") switch
            {
                double[] doubles => doubles,
                object[] items => Array.ConvertAll(items, i => i is IConvertible c ? c.ToDouble(System.Globalization.CultureInfo.InvariantCulture) : double.NaN),
                _ => [],
            };
            return FromArrayData(d);
        }
        finally { Com.Release(transform); }
    }

    internal static Matrix4x4? FromArrayData(double[] d)
    {
        if (d.Length < 13 || d.Take(13).Any(v => !double.IsFinite(v))) return null;
        var s = d[12] is > 0 ? (float)d[12] : 1f;
        return new Matrix4x4(
            (float)d[0] * s, (float)d[1] * s, (float)d[2] * s, 0,
            (float)d[3] * s, (float)d[4] * s, (float)d[5] * s, 0,
            (float)d[6] * s, (float)d[7] * s, (float)d[8] * s, 0,
            (float)d[9], (float)d[10], (float)d[11], 1);
    }
}
