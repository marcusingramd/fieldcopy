using System.Text.Json;
using System.Text.Json.Serialization;

namespace Fieldcopy.Core;

/// <summary>What the decoder found, as Message in src-tauri/decoder/src/engine.rs.</summary>
[JsonPolymorphic(TypeDiscriminatorPropertyName = "type")]
[JsonDerivedType(typeof(Result), "result")]
[JsonDerivedType(typeof(Letters), "letters")]
[JsonDerivedType(typeof(Measured), "stats")]
internal abstract record Message
{
    /// <summary>`Ago` is how many seconds ago the last letter was sent.</summary>
    public sealed record Result(Copy Copy, Copy Pending, double? Hz, double? Wpm, double Ago = 0) : Message;

    /// <summary>For the conversation. Only native code reads them.</summary>
    [method: JsonConstructor]
    public sealed record Letters([property: JsonPropertyName("letters")] JsonElement All) : Message;

    public sealed record Measured : Message;
}
