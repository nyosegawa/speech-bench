# Turn taking is scored at the last frame before a pause in separated audio

A two-channel predictor forecasts speech at every frame. An ASR or synthesis run gives one result per
utterance and cannot preserve those frames or the speakers' overlap. The MaAI adapter measures the official
stream at its native cadence and writes the same timed probabilities that speech.cpp writes from a recording.
The scorer can read either file. The CPU path measures MaAI's CPU deployment including ONNX Runtime for Mimi
and the 8-bit Nemotron graph. The large model uses CUDA. Device choices are explicit because moving an encoder
changes both precision and timing.

The diagnostic labels pauses by the energy of the two separate channels before and after them. It ranks the
other speaker's score on the last frame before the silence. Reading a later score would give the model some of
the pause and make the task easier as the pause lengthens. A fixed absolute level keeps future audio out of
the decision about each frame. A conversation without both kinds of event has no AUC and is refused.

This score is only for comparing predictions on the same audio. A quiet speaker, bleed or a change of recording
level can change the labels. The events and the test conversations differ from MaAI's published evaluation.
