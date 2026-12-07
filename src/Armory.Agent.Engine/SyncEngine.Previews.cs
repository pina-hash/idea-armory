namespace Armory.Agent.Engine;

// Checked in parts' 3D previews, sent to the website after a pass that reached the server
// (PreviewSender.cs). Never fails the pass: a stop still stops it.
public sealed partial class SyncEngine
{
    private async Task SendPreviewsAsync(CancellationToken ct)
    {
        if (previewSender is null) return;
        try
        {
            var sent = await previewSender.SendAsync(ct);
            if (sent > 0) deps.Log?.Invoke($"3d preview: sent {sent}");
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
        catch (Exception error) { deps.Log?.Invoke("3d preview: " + error.Message); }
    }
}
