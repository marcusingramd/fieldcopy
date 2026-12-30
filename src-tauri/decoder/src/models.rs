//! Runs the models.

use std::io::Cursor;

use tract_onnx::prelude::*;

type Plan = Arc<TypedRunnableModel>;

fn prepare(bytes: &[u8], inputs: &[InferenceFact]) -> TractResult<Plan> {
    // The full model says its output has another shape than it does.
    let onnx = tract_onnx::onnx().with_ignore_output_shapes(true).with_ignore_value_info(true);
    let mut model = onnx.model_for_read(&mut Cursor::new(bytes))?;
    for (i, fact) in inputs.iter().enumerate() {
        model = model.with_input_fact(i, fact.clone())?;
    }
    model.into_optimized()?.into_runnable()
}

/// The characters that the models know. The class after them means that there is none.
pub const VOCABULARY: &[u8; 41] = b",./0123456789?ABCDEFGHIJKLMNOPQRSTUVWXYZ ";
pub const CLASSES: usize = VOCABULARY.len() + 1;

/// Reads letters from sound.
pub struct Letters {
    plan: Plan,
    shape: [usize; 4],
}

impl Letters {
    /// `dims` are the time steps and pitches it reads.
    pub fn new(bytes: &[u8], dims: [usize; 2]) -> TractResult<Self> {
        let shape = [1, 1, dims[0], dims[1]];
        Ok(Letters { plan: prepare(bytes, &[f32::fact(shape).into()])?, shape })
    }

    /// The score of each class at each step.
    pub fn read(&self, input: &[f32]) -> TractResult<Vec<f32>> {
        let output = self.plan.run(tvec!(Tensor::from_shape(&self.shape, input)?.into()))?;
        floats(&output[0])
    }
}

/// Must match src/decoder/reader.ts.
const LENGTH: usize = 320;
const FEATURES: usize = 9;

/// Works out who is talking.
pub struct Reader(Plan);

impl Reader {
    pub fn new(bytes: &[u8]) -> TractResult<Self> {
        let inputs = [i64::fact([1, LENGTH]).into(), f32::fact([1, LENGTH, FEATURES]).into()];
        Ok(Reader(prepare(bytes, &inputs)?))
    }

    /// Where stations start, what each letter is part of, and which station sent it, one after the other.
    pub fn read(&self, ids: &[i64], signal: &[f32]) -> TractResult<Vec<f32>> {
        let output = self.0.run(tvec!(
            Tensor::from_shape(&[1, LENGTH], ids)?.into(),
            Tensor::from_shape(&[1, LENGTH, FEATURES], signal)?.into(),
        ))?;
        let mut all = Vec::new();
        for part in &output {
            all.extend(floats(part)?);
        }
        Ok(all)
    }
}

fn floats(value: &TValue) -> TractResult<Vec<f32>> {
    Ok(value.to_plain_array_view::<f32>()?.iter().copied().collect())
}
