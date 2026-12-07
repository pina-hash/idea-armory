using Armory.Agent.Engine;
using Armory.SolidWorks;

namespace Armory.Agent;

// The engine's view of the 3D previews this computer keeps (PreviewMeshStore, keyed by the
// upper-case SHA-256 of a file's bytes; the engine's content hashes are lower case).
internal sealed class StoredPreviewSource(PreviewMeshStore store) : IPreviewMeshSource
{
    public byte[]? ForHash(string contentHash) => store.Get(contentHash.ToUpperInvariant());
}
