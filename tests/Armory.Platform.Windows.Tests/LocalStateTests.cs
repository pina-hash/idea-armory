using Armory.Core;
using Xunit.Abstractions;

namespace Armory.Platform.Windows.Tests;

public sealed class LocalStateTests(ITestOutputHelper output)
{
    [WindowsTheory]
    [InlineData("~$part.SLDPRT")][InlineData("project/~$part.SLDASM")][InlineData("desktop.ini")]
    [InlineData("folder/Thumbs.db")][InlineData(".armory/a")][InlineData("a/.ARMORY/b")]
    public void Ignored_paths_never_enter_inventory(string path) => Assert.True(VaultIgnore.IsIgnored(path));

    [WindowsFact]
    public void Cache_avoids_unchanged_hashes_and_aged_rescan_catches_restored_timestamp()
    {
        using var vault = new TestVault();
        var file = vault.File("part.txt");
        File.WriteAllText(file, "first");
        // Outside the racy window, so an unchanged file is trusted.
        File.SetLastWriteTimeUtc(file, DateTime.UtcNow.AddMinutes(-1));
        using var scanner = new LocalChangeDetector(vault.Paths, TimeSpan.Zero);
        var first = scanner.Scan();
        Assert.Equal(1, first.HashesComputed);
        Assert.Equal(0, scanner.Scan().HashesComputed);
        var timestamp = File.GetLastWriteTimeUtc(file);
        File.WriteAllText(file, "other");
        File.SetLastWriteTimeUtc(file, timestamp);
        var refreshed = scanner.Scan(fullRescan: true);
        Assert.Equal(1, refreshed.HashesComputed);
        Assert.NotEqual(first.Files[0].Hash, refreshed.Files[0].Hash);
    }

    // 0.4.1 (quiet passes of 15 to 20 seconds on IDEA-06: the scan opened every file of the vault
    // for reading on every pass, and every open is a look by the virus scanner). A read-only file
    // the cache already read at its path, with the same NTFS id, size, time and bit, is taken from
    // a stamp read for attributes only: never opened for reading again. A writable file is opened
    // every time, so a program holding it for writing is still seen (feedback N4), and anything
    // that changed (the bit, the id, the size, the time) is read again.
    // 0.6.2 (incidents 60ded5b2, d5555bd1): the first scan after a start opens every writable file
    // once, and each open waits for the virus scanner. The scan reads a few files at once, and
    // what it finds is the same as reading them one by one: every file, its own hash, in order.
    [WindowsFact]
    public void A_scan_reads_several_files_at_once_and_finds_exactly_what_one_at_a_time_would()
    {
        using var vault = new TestVault();
        var names = Enumerable.Range(0, 12).Select(i => $"part{i:D2}.SLDPRT").ToArray();
        foreach (var name in names) File.WriteAllText(vault.File(name), "bytes of " + name);
        using var scanner = new LocalChangeDetector(vault.Paths);
        int inside = 0, most = 0;
        scanner.WhileHashing = _ =>
        {
            var now = Interlocked.Increment(ref inside);
            int seen;
            while ((seen = Volatile.Read(ref most)) < now && Interlocked.CompareExchange(ref most, now, seen) != seen) { }
            Thread.Sleep(50);
            Interlocked.Decrement(ref inside);
        };
        var scan = scanner.Scan();
        Assert.Equal(names, scan.Files.Select(f => f.Path.Value).ToArray());
        foreach (var file in scan.Files)
            Assert.Equal(Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(File.ReadAllBytes(vault.File(file.Path.Value)))), file.Hash);
        Assert.Equal(names.Length, scan.HashesComputed);
        Assert.Empty(scan.Problems);
        // The positive control: more than one reader at once wherever the computer has the cores.
        if (LocalChangeDetector.ReadersAtOnce > 1) Assert.True(most > 1, $"at most {most} at once");
        else Assert.Equal(1, most);
        Assert.True(most <= LocalChangeDetector.ReadersAtOnce);
    }

    [WindowsFact]
    public void A_read_only_file_already_read_is_taken_from_its_stamp_and_a_writable_one_is_still_opened()
    {
        using var vault = new TestVault();
        foreach (var name in new[] { "a.SLDPRT", "b.SLDPRT", "c.SLDPRT", "d.SLDPRT" }) File.WriteAllText(vault.File(name), "bytes of " + name);
        var written = DateTime.UtcNow.AddMinutes(-1); // outside the racy window
        foreach (var file in Directory.EnumerateFiles(vault.Root)) File.SetLastWriteTimeUtc(file, written);
        foreach (var name in new[] { "a.SLDPRT", "b.SLDPRT", "d.SLDPRT" }) File.SetAttributes(vault.File(name), FileAttributes.ReadOnly);
        using var scanner = new LocalChangeDetector(vault.Paths);
        var opened = new List<string>();
        scanner.WhileHashing = file => { lock (opened) opened.Add(Path.GetFileName(file)); };
        var first = scanner.Scan();
        Assert.Equal(4, first.HashesComputed);
        Assert.Equal(0, first.TakenFromStamp);
        Assert.Equal(4, opened.Count);

        // Unchanged: only the writable one is opened, and every hash is the one read before.
        opened.Clear();
        var quiet = scanner.Scan();
        Assert.Equal(["c.SLDPRT"], opened);
        Assert.Equal(3, quiet.TakenFromStamp);
        Assert.Equal(0, quiet.HashesComputed);
        Assert.Equal(first.Files, quiet.Files);

        // Read-only and held by a reader: still taken from its stamp. Writable and held for writing:
        // opened, refused, carried over unread, as before.
        using (new FileStream(vault.File("b.SLDPRT"), FileMode.Open, FileAccess.Read, FileShare.Read))
        using (new FileStream(vault.File("c.SLDPRT"), FileMode.Open, FileAccess.ReadWrite, FileShare.Read))
        {
            opened.Clear();
            var held = scanner.Scan();
            // c's open is refused before anything is read (WhileHashing runs once a file is open).
            Assert.Empty(opened);
            Assert.Equal(3, held.TakenFromStamp);
            Assert.True(held.Files.Single(f => f.Path.Value == "c.SLDPRT").Unread);
            Assert.False(held.Files.Single(f => f.Path.Value == "b.SLDPRT").Unread);
            Assert.Equal(["c.SLDPRT"], held.Held);
        }

        // The bit cleared: read again (and reported writable). Another file put at d's path with
        // the same size, time and bit (a new NTFS id): read again. c, unread last time: read again.
        File.SetAttributes(vault.File("a.SLDPRT"), FileAttributes.Normal);
        File.SetAttributes(vault.File("d.SLDPRT"), FileAttributes.Normal);
        File.Delete(vault.File("d.SLDPRT"));
        File.WriteAllText(vault.File("d.SLDPRT"), "bytes of D.SLDPRT");
        File.SetLastWriteTimeUtc(vault.File("d.SLDPRT"), written);
        File.SetAttributes(vault.File("d.SLDPRT"), FileAttributes.ReadOnly);
        opened.Clear();
        var changed = scanner.Scan();
        Assert.Equal(["a.SLDPRT", "c.SLDPRT", "d.SLDPRT"], opened.Order(StringComparer.Ordinal));
        Assert.Equal(1, changed.TakenFromStamp);
        Assert.False(changed.Files.Single(f => f.Path.Value == "a.SLDPRT").ReadOnly);
        Assert.False(changed.Files.Single(f => f.Path.Value == "c.SLDPRT").Unread);
        Assert.Equal(TestVault.Hash(System.Text.Encoding.UTF8.GetBytes("bytes of D.SLDPRT")), changed.Files.Single(f => f.Path.Value == "d.SLDPRT").Hash);
        output.WriteLine($"quiet scan: {quiet.TakenFromStamp} of {quiet.Files.Count} files taken from their stamp, {opened.Count} opened after the changes");
    }

    // 0.3.3 (feedback N3: the scan after a 542 MB slice of a download read all of it once more): a
    // file Armory put in place itself is known by the hash it checked, so the next scan takes it
    // without reading the file, just written as it is, until the file is written again.
    [WindowsFact]
    public void A_file_armory_wrote_is_not_read_again_until_it_changes()
    {
        using var vault = new TestVault();
        using var scanner = new LocalChangeDetector(vault.Paths);
        Assert.Equal(0, scanner.Scan().HashesComputed);
        var file = vault.File("part.txt");
        File.WriteAllText(file, "downloaded");
        Assert.True(VaultPath.TryCreate("part.txt", out var path, out _));
        var hash = Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes("downloaded")));
        Assert.True(scanner.Seed(path, hash));
        var next = scanner.Scan();
        Assert.Equal(0, next.HashesComputed);
        Assert.Equal(hash, Assert.Single(next.Files).Hash);
        Assert.Equal(0, scanner.Scan().HashesComputed);
        // Written again: read again.
        File.WriteAllText(file, "saved again");
        File.SetLastWriteTimeUtc(file, DateTime.UtcNow.AddMinutes(1));
        var after = scanner.Scan();
        Assert.Equal(1, after.HashesComputed);
        Assert.NotEqual(hash, Assert.Single(after.Files).Hash);
    }

    [WindowsFact]
    public void Rename_uses_real_NTFS_identity()
    {
        using var vault = new TestVault();
        File.WriteAllText(vault.File("part.txt"), "bytes");
        using var scanner = new LocalChangeDetector(vault.Paths);
        var first = scanner.Scan();
        File.Move(vault.File("part.txt"), vault.File("renamed.txt"));
        var next = scanner.Scan();
        var rename = Assert.Single(next.Renames!);
        Assert.Equal(first.Files[0].FileId, rename.FileId);
        Assert.Equal("part.txt", rename.Before.Value);
        Assert.Equal("renamed.txt", rename.After.Value);
    }

    [WindowsFact]
    public void Real_ignored_files_are_excluded_from_full_scan()
    {
        using var vault = new TestVault();
        Directory.CreateDirectory(vault.File(".armory"));
        foreach (var file in new[] { "~$part.SLDPRT", "desktop.ini", "Thumbs.db", ".armory/private.txt", "visible.txt" })
            File.WriteAllText(vault.File(file), "bytes");
        using var scanner = new LocalChangeDetector(vault.Paths);
        Assert.Equal("visible.txt", Assert.Single(scanner.Scan(fullRescan: true).Files).Path.Value);
    }

    [WindowsFact]
    public async Task Unreadable_file_is_reported_without_inventing_a_deletion()
    {
        using var vault = new TestVault();
        var file = vault.File("part.txt");
        File.WriteAllText(file, "bytes");
        using var scanner = new LocalChangeDetector(vault.Paths);
        var first = scanner.Scan();
        using var child = new ChildProcess("hold", file);
        Assert.Equal("READY", await child.ReadLine());
        var blocked = scanner.Scan(fullRescan: true);
        Assert.NotEmpty(blocked.Problems);
        // Kept as it was, and marked as not read this time (feedback N4).
        Assert.Equal(first.Files[0] with { Unread = true }, Assert.Single(blocked.Files));
    }

    // Feedback N4: SolidWorks holds a part it has open for writing, so the scan can't open it.
    // The entry carried over says so (Unread) instead of passing the old hash and read-only bit
    // off as the disk's, and the first scan that can read the file again hashes it, even when
    // the writer put its size and time back.
    [WindowsFact]
    public void A_file_held_open_for_writing_is_marked_unread_and_hashed_again_once_readable()
    {
        using var vault = new TestVault();
        var file = vault.File("part.SLDPRT");
        File.WriteAllBytes(file, [1, 2, 3, 4]);
        var written = DateTime.UtcNow.AddMinutes(-1); // outside the racy window
        File.SetLastWriteTimeUtc(file, written);
        using var scanner = new LocalChangeDetector(vault.Paths);
        var first = Assert.Single(scanner.Scan().Files);
        Assert.False(first.Unread);
        Assert.Equal(TestVault.Hash([1, 2, 3, 4]), first.Hash);
        using (var solidWorks = new FileStream(file, FileMode.Open, FileAccess.ReadWrite, FileShare.Read))
        {
            // Saved through the handle, the same size.
            solidWorks.Write([9, 9, 9, 9]);
            solidWorks.Flush(flushToDisk: true);
            var held = scanner.Scan();
            Assert.Contains(held.Problems, p => p.StartsWith("part.SLDPRT", StringComparison.OrdinalIgnoreCase));
            var carried = Assert.Single(held.Files);
            Assert.True(carried.Unread);
            Assert.Equal(first with { Unread = true }, carried);
            Assert.Equal(0, held.HashesComputed);
        }
        // Closed, with its time put back as it was: only Unread says it must be read again.
        File.SetLastWriteTimeUtc(file, written);
        var closed = scanner.Scan();
        var read = Assert.Single(closed.Files);
        Assert.False(read.Unread);
        Assert.Equal(first.Size, read.Size);
        Assert.Equal(first.LastWriteUtc, read.LastWriteUtc);
        Assert.Equal(1, closed.HashesComputed);
        Assert.Equal(TestVault.Hash([9, 9, 9, 9]), read.Hash);
        output.WriteLine($"held: unread with the old hash; closed: hashed again to {read.Hash[..8]} with equal size and time");
    }

    [WindowsFact]
    public async Task Five_thousand_files_with_real_watcher_overflow_match_clean_scan()
    {
        using var vault = new TestVault();
        using var scanner = new LocalChangeDetector(vault.Paths, TimeSpan.Zero, 4096);
        using var stalled = new ManualResetEventSlim();
        using var release = new ManualResetEventSlim();
        var blockedOnce = 0;
        scanner.AfterHint = () =>
        {
            if (Interlocked.Exchange(ref blockedOnce, 1) == 0)
            { stalled.Set(); release.Wait(TimeSpan.FromSeconds(60)); }
        };
        File.WriteAllText(vault.File("trigger.txt"), "trigger");
        Assert.True(stalled.Wait(TimeSpan.FromSeconds(10)));
        try
        {
            Parallel.For(0, 5000, i => File.WriteAllText(vault.File($"file-{i:D5}.txt"), $"created-{i}"));
        }
        finally { release.Set(); }
        for (var attempt = 0; scanner.OverflowCount == 0 && attempt < 100; attempt++) await Task.Delay(50);
        Assert.True(scanner.OverflowCount > 0, "The undersized watcher must actually overflow; an injected error is not sufficient.");
        var created = scanner.Scan();
        Assert.Equal(5001, created.Files.Count);
        Parallel.For(0, 5000, i => File.WriteAllText(vault.File($"file-{i:D5}.txt"), $"edited--{i}"));
        Parallel.For(0, 5000, i => File.Move(vault.File($"file-{i:D5}.txt"), vault.File($"renamed-{i:D5}.txt")));
        var renamed = scanner.Scan();
        Assert.Equal(5000, renamed.Renames!.Count);
        Parallel.For(0, 2500, i => File.Delete(vault.File($"renamed-{i:D5}.txt")));
        var final = scanner.Scan(fullRescan: true);
        using var clean = new LocalChangeDetector(vault.Paths, TimeSpan.Zero);
        var truth = clean.Scan(fullRescan: true);
        Assert.Empty(final.Problems);
        Assert.Empty(truth.Problems);
        Assert.Equal(truth.Files.Select(f => (f.Path, f.FileId, f.Size, f.LastWriteUtc, f.Hash)),
            final.Files.Select(f => (f.Path, f.FileId, f.Size, f.LastWriteUtc, f.Hash)));
        Assert.Equal(2501, final.Files.Count);
        output.WriteLine($"CHANGE_TEST created=5000 edited=5000 renamed=5000 deleted=2500 actual_overflows={scanner.OverflowCount} final_files={final.Files.Count} matches_clean_scan=true");
    }

    [WindowsFact]
    public void Emoji_case_250_character_path_and_reserved_name_on_real_disk()
    {
        using var vault = new TestVault(32700);
        Assert.True(vault.Paths.TryResolve("😀.txt", out var emoji, out _));
        File.WriteAllText(emoji!, "emoji");
        Assert.Equal("emoji", File.ReadAllText(emoji!));
        File.WriteAllText(vault.File("Case.txt"), "first");
        File.WriteAllText(vault.File("case.TXT"), "second");
        Assert.Single(Directory.EnumerateFiles(vault.Root, "*ase.*"));
        var leaf = new string('p', 250 - vault.Root.Length - 1 - 4) + ".txt";
        Assert.True(vault.Paths.TryResolve(leaf, out var longPath, out var problem), problem);
        File.WriteAllText(longPath!, "long");
        Assert.Equal(250, longPath!.Length - 4);
        Assert.Equal("long", File.ReadAllText(longPath));
        Assert.False(vault.Paths.TryResolve("CON.txt", out _, out var reserved));
        Assert.Contains("reserved Windows device", reserved);
        Assert.DoesNotContain(Directory.EnumerateFiles(vault.Root), f => Path.GetFileName(f) == "CON.txt");
    }

    [WindowsFact]
    public void Durable_snapshots_recover_each_save_in_capture_order()
    {
        using var vault = new TestVault();
        using (var snapshots = new DurableSnapshotStore(vault.Paths))
        {
            snapshots.Capture("device:1", TestVault.PathValue(), "Alex", new MemoryStream([1]));
            snapshots.Capture("device:2", TestVault.PathValue(), "Alex", new MemoryStream([2]));
            Assert.Throws<InvalidDataException>(() => snapshots.Capture("device:1", TestVault.PathValue(), "Alex", new MemoryStream([3])));
        }
        using var recovered = new DurableSnapshotStore(vault.Paths);
        Assert.Equal(["device:1", "device:2"], recovered.Enumerate().Select(s => s.Id));
        using var saved = recovered.OpenRead("device:1");
        Assert.Equal(1, saved.ReadByte());
        using var journalStore = new DurableJournalStore(vault.File("save-journal"));
        var journal = new OfflineJournal(journalStore);
        new SaveRecorder(recovered, journal).Recover();
        Assert.Equal(2, journal.Read().Entries.Count);
    }

    [WindowsFact]
    public void A_full_rescan_without_a_cache_age_rehashes_only_what_changed()
    {
        using var vault = new TestVault();
        foreach (var i in Enumerable.Range(0, 20)) File.WriteAllText(vault.File($"part-{i:D2}.txt"), "bytes " + i);
        foreach (var file in Directory.EnumerateFiles(vault.Root)) File.SetLastWriteTimeUtc(file, DateTime.UtcNow.AddMinutes(-1));
        using var scanner = new LocalChangeDetector(vault.Paths);
        Assert.Equal(20, scanner.Scan().HashesComputed);
        Assert.Equal(0, scanner.Scan(fullRescan: true).HashesComputed);
        File.WriteAllText(vault.File("part-03.txt"), "changed bytes");
        File.SetLastWriteTimeUtc(vault.File("part-03.txt"), DateTime.UtcNow.AddMinutes(-1).AddSeconds(5));
        Assert.Equal(1, scanner.Scan(fullRescan: true).HashesComputed);
    }

    // 0.3.3: the first scan after a start hashed the whole vault again (10 to 38 seconds in the
    // field). The file map is kept in .armory: a second detector (the next start) hashes nothing it
    // can trust and every file whose bytes, size or time changed, and a file whose id changed (a
    // new file at the old path, even with the same size and time restored) is hashed too. The
    // residual risk is the scan's own: the same file rewritten with its size and time put back.
    [WindowsFact]
    public void The_first_scan_after_a_start_reuses_the_hashes_it_kept()
    {
        using var vault = new TestVault();
        foreach (var i in Enumerable.Range(0, 30)) File.WriteAllText(vault.File($"part-{i:D2}.txt"), "bytes " + i);
        var old = DateTime.UtcNow.AddMinutes(-5);
        foreach (var file in Directory.EnumerateFiles(vault.Root)) File.SetLastWriteTimeUtc(file, old);
        string before;
        using (var first = new LocalChangeDetector(vault.Paths))
        {
            Assert.Equal(30, first.Scan().HashesComputed);
            before = first.Scan().Files.Single(f => f.Path.Value == "part-07.txt").Hash;
        }
        Assert.True(File.Exists(Path.Combine(vault.Root, ".armory", "file-hashes.json")));
        File.WriteAllText(vault.File("part-03.txt"), "changed bytes");
        File.SetLastWriteTimeUtc(vault.File("part-03.txt"), old.AddSeconds(30));
        // A different file at part-07's path with its size and time put back: a new NTFS id.
        File.Delete(vault.File("part-07.txt"));
        File.WriteAllText(vault.File("part-07.txt"), "bytes x7");
        File.SetLastWriteTimeUtc(vault.File("part-07.txt"), old);
        using var second = new LocalChangeDetector(vault.Paths);
        var scan = second.Scan();
        Assert.Equal(2, scan.HashesComputed);
        Assert.Null(scan.Renames); // the first scan after a start still proves no rename from it
        Assert.Equal(TestVault.Hash("changed bytes"u8.ToArray()), scan.Files.Single(f => f.Path.Value == "part-03.txt").Hash);
        Assert.NotEqual(before, scan.Files.Single(f => f.Path.Value == "part-07.txt").Hash);
        Assert.Equal(TestVault.Hash("bytes 12"u8.ToArray()), scan.Files.Single(f => f.Path.Value == "part-12.txt").Hash);
    }

    // A file the scan hashed and nobody touched since is known unchanged without reading it; one
    // written since is not; one hashed inside the racy window is never trusted (0.3.3: check out
    // reuses the scan's hash).
    [WindowsFact]
    public void A_file_is_unchanged_since_the_scan_only_while_its_id_size_and_time_are()
    {
        using var vault = new TestVault();
        var file = vault.File("part.txt");
        File.WriteAllText(file, "first");
        File.SetLastWriteTimeUtc(file, DateTime.UtcNow.AddMinutes(-5));
        using var scanner = new LocalChangeDetector(vault.Paths);
        var entry = scanner.Scan().Files.Single();
        Assert.True(FileIdentity.StillAsHashed(file, entry.FileId, entry.Size, entry.LastWriteUtc, entry.HashedAt));
        Assert.False(FileIdentity.StillAsHashed(file, entry.FileId, entry.Size, entry.LastWriteUtc, new DateTimeOffset(entry.LastWriteUtc.AddSeconds(1), TimeSpan.Zero)));
        File.WriteAllText(file, "other");
        Assert.False(FileIdentity.StillAsHashed(file, entry.FileId, entry.Size, entry.LastWriteUtc, entry.HashedAt));
        Assert.Null(FileIdentity.Of(vault.File("missing.txt")));
    }

    // A quit or Windows ending the session stops a scan between files, at once.
    [WindowsFact]
    public void A_canceled_scan_stops_between_files()
    {
        using var vault = new TestVault();
        foreach (var i in Enumerable.Range(0, 50)) File.WriteAllText(vault.File($"part-{i:D2}.txt"), "bytes " + i);
        using var scanner = new LocalChangeDetector(vault.Paths);
        using var stop = new CancellationTokenSource();
        stop.Cancel();
        Assert.ThrowsAny<OperationCanceledException>(() => scanner.Scan(cancellationToken: stop.Token));
        Assert.Equal(50, scanner.Scan().HashesComputed);
    }

    [WindowsFact]
    public void An_edit_inside_the_racy_window_is_rehashed_even_with_the_same_size_and_time()
    {
        using var vault = new TestVault();
        var file = vault.File("part.txt");
        File.WriteAllText(file, "first");
        var written = File.GetLastWriteTimeUtc(file);
        // The hash is taken "at" the moment of the write, however slow the runner is.
        using var scanner = new LocalChangeDetector(vault.Paths, clock: new FixedClock(new DateTimeOffset(written, TimeSpan.Zero)));
        var first = scanner.Scan();
        // Same size, same last-write time, within two seconds of the hash: not trusted.
        File.WriteAllText(file, "other");
        File.SetLastWriteTimeUtc(file, written);
        var second = scanner.Scan();
        Assert.Equal(1, second.HashesComputed);
        Assert.NotEqual(first.Files[0].Hash, second.Files[0].Hash);
        Assert.Equal(TestVault.Hash("other"u8.ToArray()), second.Files[0].Hash);
    }

    [WindowsFact]
    public void A_folder_rename_is_one_move_by_directory_id_and_rehashes_nothing()
    {
        using var vault = new TestVault();
        Directory.CreateDirectory(vault.File("Robot/CopyDesignTemp/Sub/Deep"));
        Directory.CreateDirectory(vault.File("Robot/Other"));
        var inside = new[] { "Robot/CopyDesignTemp/a.txt", "Robot/CopyDesignTemp/Sub/b.txt", "Robot/CopyDesignTemp/Sub/Deep/c.txt" };
        foreach (var name in inside) File.WriteAllText(vault.File(name), name);
        foreach (var file in Directory.EnumerateFiles(vault.Root, "*", SearchOption.AllDirectories)) File.SetLastWriteTimeUtc(file, DateTime.UtcNow.AddMinutes(-1));
        using var scanner = new LocalChangeDetector(vault.Paths);
        var first = scanner.Scan();
        Assert.Equal(["Robot", "Robot/CopyDesignTemp", "Robot/CopyDesignTemp/Sub", "Robot/CopyDesignTemp/Sub/Deep", "Robot/Other"], first.Folders.Select(f => f.Path));
        Assert.All(first.Folders, f => Assert.NotNull(f.FolderId));

        Directory.Move(vault.File("Robot/CopyDesignTemp"), vault.File("Robot/Gearbox"));
        var moved = scanner.Scan();
        var move = Assert.Single(moved.FolderMoves!);
        Assert.Equal("Robot/CopyDesignTemp", move.Before);
        Assert.Equal("Robot/Gearbox", move.After);
        Assert.Equal(first.Folders.Single(f => f.Path == "Robot/CopyDesignTemp").FolderId, move.FolderId);
        Assert.Empty(moved.Renames!);
        Assert.Equal(0, moved.HashesComputed);
        Assert.Equal(3, moved.HashesReused);
        Assert.Equal(["Robot/Gearbox/Sub/Deep/c.txt", "Robot/Gearbox/Sub/b.txt", "Robot/Gearbox/a.txt"], moved.Files.Where(f => f.Path.Value.StartsWith("Robot/Gearbox/", StringComparison.Ordinal)).Select(f => f.Path.Value).Order(StringComparer.Ordinal));
        Assert.Empty(scanner.Scan().FolderMoves!);

        // A rename above and a rename below at once: top-most first, each applicable in order.
        Directory.Move(vault.File("Robot"), vault.File("Robot 2028"));
        Directory.Move(vault.File("Robot 2028/Gearbox/Sub"), vault.File("Robot 2028/Gearbox/Shafts"));
        Directory.Move(vault.File("Robot 2028/Other"), vault.File("Robot 2028/Gearbox/Other"));
        var nested = scanner.Scan();
        Assert.Equal([("Robot", "Robot 2028"), ("Robot 2028/Other", "Robot 2028/Gearbox/Other"), ("Robot 2028/Gearbox/Sub", "Robot 2028/Gearbox/Shafts")],
            nested.FolderMoves!.Select(m => (m.Before, m.After)));
        Assert.Equal(0, nested.HashesComputed);
        Assert.Empty(nested.Renames!);

        // The agent's own move is absorbed: not reported, not re-hashed.
        Directory.Move(vault.File("Robot 2028/Gearbox"), vault.File("Robot 2028/Drivetrain"));
        scanner.Absorb("Robot 2028/Gearbox", "Robot 2028/Drivetrain");
        var absorbed = scanner.Scan();
        Assert.Empty(absorbed.FolderMoves!);
        Assert.Empty(absorbed.Renames!);
        Assert.Equal(0, absorbed.HashesComputed);
        Assert.Equal(0, absorbed.HashesReused);
    }

    // NTFS refuses to rename a folder while any file inside it is open, whatever the sharing
    // mode (measured on windows-latest: "Access to the path ... is denied"). So the scan cannot
    // make a folder rename possible during the moment it hashes a file inside; what it can do,
    // and this proves, is let the file itself be renamed while it is being hashed (it shares
    // delete), and hold no handle once its hash is taken, so the folder renames at once after.
    [WindowsFact]
    public void Hashing_never_blocks_a_rename_of_the_file_or_its_folder()
    {
        using var vault = new TestVault();
        Directory.CreateDirectory(vault.File("Gearbox"));
        File.WriteAllText(vault.File("Gearbox/part.txt"), "bytes");
        using var scanner = new LocalChangeDetector(vault.Paths);
        Exception? refused = null;
        var renamed = 0;
        scanner.WhileHashing = _ =>
        {
            if (Interlocked.Exchange(ref renamed, 1) != 0) return;
            try { File.Move(vault.File("Gearbox/part.txt"), vault.File("Gearbox/plate.txt")); }
            catch (Exception error) { refused = error; }
        };
        _ = scanner.Scan();
        Assert.Null(refused);
        Assert.True(File.Exists(vault.File("Gearbox/plate.txt")));
        scanner.WhileHashing = null;
        Assert.Equal("Gearbox/plate.txt", Assert.Single(scanner.Scan().Files).Path.Value);
        // The scan returned: nothing of it is still open, so the folder renames at once.
        Directory.Move(vault.File("Gearbox"), vault.File("Drivetrain"));
        Assert.Equal("Drivetrain/plate.txt", Assert.Single(scanner.Scan().Files).Path.Value);
    }

    [WindowsFact]
    public async Task Markers_attribute_changes_and_folder_events_wake_the_engine_but_private_files_do_not()
    {
        using var vault = new TestVault();
        File.WriteAllText(vault.File("part.SLDPRT"), "bytes");
        Directory.CreateDirectory(vault.File(".armory"));
        using var scanner = new LocalChangeDetector(vault.Paths);
        async Task<bool> Wakes(Action change)
        {
            await Task.Delay(300);
            var before = scanner.HintCount;
            change();
            for (var i = 0; i < 40 && scanner.HintCount == before; i++) await Task.Delay(50);
            return scanner.HintCount != before;
        }
        Assert.True(await Wakes(() => File.WriteAllBytes(vault.File("~$part.SLDPRT"), [0])));
        Assert.True(await Wakes(() => File.SetAttributes(vault.File("part.SLDPRT"), FileAttributes.ReadOnly)));
        Assert.True(await Wakes(() => Directory.CreateDirectory(vault.File("Gearbox"))));
        Assert.False(await Wakes(() => File.WriteAllBytes(vault.File(".armory/state.json"), [0])));
        Assert.False(await Wakes(() => File.WriteAllBytes(vault.File("desktop.ini"), [0])));
        var scan = scanner.Scan();
        Assert.Equal(["~$part.SLDPRT"], scan.Markers);
        Assert.True(Assert.Single(scan.Files).ReadOnly);
    }

    // The review's case: one path over the 240-character limit (a Pack and Go tree) used to
    // keep every missing file and folder in the whole vault, forever. A problem now keeps only
    // what it could hide: the file renamed to a name that does not fit (its id is seen), and a
    // file another program holds (at its own path). Deletions elsewhere show, every scan.
    [WindowsFact]
    public async Task A_long_path_or_an_unreadable_file_never_hides_a_deletion_elsewhere()
    {
        using var vault = new TestVault();
        Directory.CreateDirectory(vault.File("Robot/Old"));
        Directory.CreateDirectory(vault.File("Robot/Pack"));
        foreach (var name in new[] { "Robot/Old/a.txt", "Robot/gone.txt", "Robot/kept.txt", "Robot/held.txt", "Robot/Pack/renamed.txt" })
            File.WriteAllText(vault.File(name), name);
        using var scanner = new LocalChangeDetector(vault.Paths);
        Assert.Empty(scanner.Scan().Problems);
        string LongName(int total, char fill) => new string(fill, total - (Path.GetFullPath(vault.Root).Length + 1 + "Robot/Pack/".Length) - 4) + ".txt";
        File.WriteAllText(vault.File("Robot/Pack/" + LongName(250, 'p')), "too long");
        File.Move(vault.File("Robot/Pack/renamed.txt"), vault.File("Robot/Pack/" + LongName(245, 'r')));
        File.Delete(vault.File("Robot/gone.txt"));
        Directory.Delete(vault.File("Robot/Old"), recursive: true);
        using var child = new ChildProcess("hold", vault.File("Robot/held.txt"));
        Assert.Equal("READY", await child.ReadLine());
        for (var pass = 0; pass < 3; pass++)
        {
            var scan = scanner.Scan();
            Assert.Equal(3, scan.Problems.Count);
            var files = scan.Files.Select(f => f.Path.Value).ToArray();
            Assert.Equal(["Robot/Pack/renamed.txt", "Robot/held.txt", "Robot/kept.txt"], files.Order(StringComparer.Ordinal));
            Assert.Equal(["Robot", "Robot/Pack"], scan.Folders.Select(f => f.Path));
            Assert.Empty(scan.FolderMoves!);
            Assert.Empty(scan.Renames!);
        }
        child.Kill();
        var released = scanner.Scan();
        Assert.Equal(2, released.Problems.Count);
        Assert.Contains(released.Files, f => f.Path.Value == "Robot/held.txt" && f.Hash == TestVault.Hash("Robot/held.txt"u8.ToArray()));
        Assert.DoesNotContain(released.Folders, f => f.Path == "Robot/Old");
    }

    // A folder that cannot be listed keeps what is inside it, and only that.
    [WindowsFact]
    public void A_folder_that_cannot_be_listed_keeps_only_what_is_inside_it()
    {
        using var vault = new TestVault();
        Directory.CreateDirectory(vault.File("Locked/Inner"));
        Directory.CreateDirectory(vault.File("Other"));
        File.WriteAllText(vault.File("Locked/Inner/inside.txt"), "inside");
        File.WriteAllText(vault.File("Other/gone.txt"), "gone");
        File.WriteAllText(vault.File("loose.txt"), "loose");
        using var scanner = new LocalChangeDetector(vault.Paths);
        _ = scanner.Scan();
        var locked = new DirectoryInfo(vault.File("Locked"));
        var deny = new System.Security.AccessControl.FileSystemAccessRule(System.Security.Principal.WindowsIdentity.GetCurrent().User!,
            System.Security.AccessControl.FileSystemRights.ListDirectory, System.Security.AccessControl.AccessControlType.Deny);
        var security = locked.GetAccessControl();
        security.AddAccessRule(deny);
        locked.SetAccessControl(security);
        try
        {
            Directory.Delete(vault.File("Other"), recursive: true);
            File.Delete(vault.File("loose.txt"));
            var scan = scanner.Scan();
            Assert.NotEmpty(scan.Problems);
            Assert.Equal(["Locked/Inner/inside.txt"], scan.Files.Select(f => f.Path.Value));
            Assert.Equal(["Locked", "Locked/Inner"], scan.Folders.Select(f => f.Path));
            Assert.Empty(scan.FolderMoves!);
        }
        finally
        {
            security.RemoveAccessRule(deny);
            locked.SetAccessControl(security);
        }
    }

    // The review's ordering cases on real folders: a chain (Gearbox to "Gearbox old", then
    // "Gearbox v2" to Gearbox) vacates Gearbox first, and a swap goes through a temporary name.
    [WindowsFact]
    public void Folder_moves_come_in_an_order_that_can_be_applied()
    {
        using var vault = new TestVault();
        foreach (var folder in new[] { "Robot/Gearbox/Sub", "Robot/Gearbox v2/Sub", "Robot/A", "Robot/B" }) Directory.CreateDirectory(vault.File(folder));
        foreach (var file in new[] { "Robot/Gearbox/Sub/old.txt", "Robot/Gearbox v2/Sub/new.txt", "Robot/A/a.txt", "Robot/B/b.txt" })
            File.WriteAllText(vault.File(file), file);
        using var scanner = new LocalChangeDetector(vault.Paths);
        _ = scanner.Scan();
        Directory.Move(vault.File("Robot/Gearbox"), vault.File("Robot/Gearbox old"));
        Directory.Move(vault.File("Robot/Gearbox v2"), vault.File("Robot/Gearbox"));
        var chain = scanner.Scan();
        Assert.Equal([("Robot/Gearbox", "Robot/Gearbox old"), ("Robot/Gearbox v2", "Robot/Gearbox")], chain.FolderMoves!.Select(m => (m.Before, m.After)));
        Assert.Empty(chain.Renames!);

        Directory.Move(vault.File("Robot/A"), vault.File("Robot/T"));
        Directory.Move(vault.File("Robot/B"), vault.File("Robot/A"));
        Directory.Move(vault.File("Robot/T"), vault.File("Robot/B"));
        var swap = scanner.Scan();
        Assert.Equal([("Robot/A", "Robot/A (moving)"), ("Robot/B", "Robot/A"), ("Robot/A (moving)", "Robot/B")], swap.FolderMoves!.Select(m => (m.Before, m.After)));
        Assert.Empty(swap.Renames!);
        Assert.Equal(TestVault.Hash("Robot/B/b.txt"u8.ToArray()), swap.Files.Single(f => f.Path.Value == "Robot/A/b.txt").Hash);
        Assert.Equal(TestVault.Hash("Robot/A/a.txt"u8.ToArray()), swap.Files.Single(f => f.Path.Value == "Robot/B/a.txt").Hash);
    }

    // The folder map survives a restart (.armory\folder-ids.json), so a folder renamed while
    // Armory was closed is still one move. Without a map the first scan says it cannot tell
    // (null), never "none". A scan's moves are written only when the next scan starts, so a
    // crash before the engine handled them reports them again; the agent's own moves are
    // written at once and never come back.
    [WindowsFact]
    public void The_first_scan_after_a_start_proves_moves_only_from_a_saved_folder_map()
    {
        using var vault = new TestVault();
        Directory.CreateDirectory(vault.File("Robot/Gearbox"));
        File.WriteAllText(vault.File("Robot/Gearbox/part.txt"), "part");
        (string, string)[] Moves(LocalScan scan) => scan.FolderMoves!.Select(m => (m.Before, m.After)).ToArray();
        using (var scanner = new LocalChangeDetector(vault.Paths))
        {
            var first = scanner.Scan();
            Assert.Null(first.FolderMoves);
            Assert.Null(first.Renames);
            var second = scanner.Scan();
            Assert.Empty(second.FolderMoves!);
            Assert.Empty(second.Renames!);
        }
        Directory.Move(vault.File("Robot/Gearbox"), vault.File("Robot/Drivetrain"));
        using (var restarted = new LocalChangeDetector(vault.Paths))
        {
            var scan = restarted.Scan();
            Assert.Equal([("Robot/Gearbox", "Robot/Drivetrain")], Moves(scan));
            Assert.Null(scan.Renames);
        }
        // That instance stopped before another scan: the move is reported again.
        using (var again = new LocalChangeDetector(vault.Paths))
        {
            Assert.Equal([("Robot/Gearbox", "Robot/Drivetrain")], Moves(again.Scan()));
            Assert.Empty(again.Scan().FolderMoves!);
        }
        using (var acknowledged = new LocalChangeDetector(vault.Paths))
        {
            Assert.Empty(acknowledged.Scan().FolderMoves!);
            Directory.Move(vault.File("Robot/Drivetrain"), vault.File("Robot/Intake"));
            acknowledged.Absorb("Robot/Drivetrain", "Robot/Intake");
        }
        using (var afterOwnMove = new LocalChangeDetector(vault.Paths))
            Assert.Empty(afterOwnMove.Scan().FolderMoves!);
        File.WriteAllText(vault.File(".armory/" + LocalChangeDetector.FolderMapName), "{not json");
        using (var unreadable = new LocalChangeDetector(vault.Paths))
            Assert.Null(unreadable.Scan().FolderMoves);
    }
}

internal sealed class FixedClock(DateTimeOffset now) : TimeProvider
{
    public override DateTimeOffset GetUtcNow() => now;
}
