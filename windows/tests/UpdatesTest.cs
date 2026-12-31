using Fieldcopy.Core;
using Xunit;

namespace Fieldcopy.Tests;

public class UpdatesTest
{
    private static Release Make(string tag, bool draft = false, string file = "a_windows_x64.exe") =>
        new(tag, draft, [new("a.apk", "apk"), new(file, $"{tag} {file}")]);

    private static string? Newest(params Release[] releases) => Updates.Newest(releases, new Version(0, 3, 0), "_windows_x64.exe")?.Version;

    [Fact]
    public void FindsTheNewest()
    {
        Assert.Equal("0.10.0", Newest(Make("app-v0.4.0"), Make("app-v0.10.0"), Make("app-v0.9.1")));
        Assert.Null(Newest(Make("app-v0.3.0"), Make("app-v0.2.9"), Make("v9.0.0"), Make("app-vx"), Make("app-v0.4.0", draft: true)));
        // One that is only for other computers.
        Assert.Null(Newest(Make("app-v0.4.0", file: "a_windows_arm64.exe")));
        Assert.Null(Newest());
    }
}
