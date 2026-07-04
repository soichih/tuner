import { useEffect, useState, useRef } from 'react';
import './Tuner.css';

// Note names for the chromatic scale
const NOTE_STRINGS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

function frequencyToNote(frequency) {
  const noteNum = 12 * (Math.log(frequency / 440) / Math.log(2));
  const noteIdx = Math.round(noteNum) + 69;
  const octave = Math.floor(noteIdx / 12) - 1;
  const noteName = NOTE_STRINGS[noteIdx % 12];
  const a4 = 440;
  const halfStepsFromA4 = noteIdx - 69;
  const targetFreq = a4 * Math.pow(2, halfStepsFromA4 / 12);
  const cents = Math.floor((1200 * Math.log(frequency / targetFreq)) / Math.log(2));

  return { noteName, octave, cents, targetFreq };
}

function Tuner() {
  const [isListening, setIsListening] = useState(false);
  const [currentNote, setCurrentNote] = useState(null);
  const [cents, setCents] = useState(0);
  const [frequency, setFrequency] = useState(0);
  const [error, setError] = useState(null);
  const [volume, setVolume] = useState(0);
  const [frequencyHistory, setFrequencyHistory] = useState([]);

  const audioContextRef = useRef(null);
  const analyserRef = useRef(null);
  const microphoneRef = useRef(null);
  const rafIdRef = useRef(null);
  const detectionHistoryRef = useRef([]);
  const stableNoteRef = useRef(null);
  const stableCountRef = useRef(0);

  useEffect(() => {
    startListening();

    return () => {
      stopListening();
    };
  }, []);

  async function startListening() {
    try {
      setError(null);

      // Request microphone access
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });

      // Create audio context and analyser
      const audioContext = new (window.AudioContext || window.webkitAudioContext)();
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 8192; // Larger FFT for better frequency resolution
      analyser.smoothingTimeConstant = 0.3; // Lower for more responsive updates

      const microphone = audioContext.createMediaStreamSource(stream);
      microphone.connect(analyser);

      audioContextRef.current = audioContext;
      analyserRef.current = analyser;
      microphoneRef.current = stream;

      setIsListening(true);
      detectPitch();
    } catch (err) {
      setError(`Microphone access denied: ${err.message}`);
    }
  }

  function stopListening() {
    if (rafIdRef.current) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }

    if (microphoneRef.current) {
      microphoneRef.current.getTracks().forEach((track) => track.stop());
      microphoneRef.current = null;
    }

    if (audioContextRef.current) {
      audioContextRef.current.close();
      audioContextRef.current = null;
    }

    analyserRef.current = null;
    setIsListening(false);
    setCurrentNote(null);
    setFrequency(0);
    setCents(0);
    setVolume(0);
    detectionHistoryRef.current = [];
    stableNoteRef.current = null;
    stableCountRef.current = 0;
  }

  function detectPitch() {
    if (!analyserRef.current || !audioContextRef.current) return;

    const analyser = analyserRef.current;
    const bufferLength = analyser.fftSize;
    const buffer = new Float32Array(bufferLength);
    const sampleRate = audioContextRef.current.sampleRate;

    function autoCorrelate(buffer, sampleRate) {
      // Calculate RMS to check if there's enough signal
      let rms = 0;
      for (let i = 0; i < buffer.length; i++) {
        rms += buffer[i] * buffer[i];
      }
      rms = Math.sqrt(rms / buffer.length);

      // Not enough signal
      if (rms < 0.01) return -1;

      // Autocorrelation
      let SIZE = buffer.length;
      let maxSamples = Math.floor(SIZE / 2);
      let bestOffset = -1;
      let bestCorrelation = 0;
      let foundGoodCorrelation = false;

      // Skip first samples to avoid low frequencies causing issues
      let minOffset = Math.floor(sampleRate / 1000); // Skip up to 1000 Hz
      let maxOffset = Math.floor(sampleRate / 60); // Down to 60 Hz

      let correlations = [];

      for (let offset = minOffset; offset < Math.min(maxOffset, maxSamples); offset++) {
        let correlation = 0;

        for (let i = 0; i < maxSamples; i++) {
          const diff = buffer[i] - buffer[i + offset];
          correlation += diff * diff;
        }

        correlation = 1 - Math.sqrt(correlation / maxSamples);
        correlations[offset] = correlation;

        if (correlation > 0.9 && correlation > bestCorrelation) {
          foundGoodCorrelation = true;
          bestCorrelation = correlation;
          bestOffset = offset;
        }
      }

      if (!foundGoodCorrelation || bestOffset === -1) return -1;

      // Parabolic interpolation for sub-sample precision
      let refinedOffset = bestOffset;
      if (bestOffset > minOffset && bestOffset < maxOffset - 1) {
        const y1 = correlations[bestOffset - 1] || 0;
        const y2 = correlations[bestOffset];
        const y3 = correlations[bestOffset + 1] || 0;

        // Improved parabolic interpolation
        const denom = 2 * (2 * y2 - y1 - y3);
        if (denom !== 0) {
          const shift = (y3 - y1) / denom;
          // Only apply shift if it's reasonable (within ±1.0)
          if (Math.abs(shift) < 1.0) {
            refinedOffset = bestOffset + shift;
          }
        }
      }

      return sampleRate / refinedOffset;
    }

    function update() {
      analyser.getFloatTimeDomainData(buffer);
      const detectedFreq = autoCorrelate(buffer, sampleRate);

      // Calculate volume (RMS)
      let sum = 0;
      for (let i = 0; i < buffer.length; i++) {
        sum += buffer[i] * buffer[i];
      }
      const rms = Math.sqrt(sum / buffer.length);
      // Convert to decibels (add small value to avoid log(0))
      const volumeDB = 20 * Math.log10(Math.max(rms, 0.00001));
      setVolume(Math.max(0, Math.min(100, ((volumeDB + 60) * 100) / 60))); // Convert dB to 0-100 for meter

      // Add to frequency history for visualization
      if (detectedFreq > 60 && detectedFreq < 1200) {
        const now = Date.now();
        setFrequencyHistory((prev) => {
          // Remove samples older than 2 seconds
          const filtered = prev.filter((s) => now - s.timestamp < 2000);
          const newHistory = [
            ...filtered,
            {
              frequency: detectedFreq,
              volume: volumeDB, // Store as dB
              timestamp: now,
            },
          ];
          // Keep last 200 samples
          return newHistory.slice(-200);
        });
      }

      // Only update if we detect a valid frequency (roughly 60Hz to 1200Hz range)
      if (detectedFreq > 60 && detectedFreq < 1200) {
        const noteInfo = frequencyToNote(detectedFreq);
        const detectedNoteName = `${noteInfo.noteName}${noteInfo.octave}`;

        // Add to detection history (keep last 5 detections)
        detectionHistoryRef.current.push(detectedNoteName);
        if (detectionHistoryRef.current.length > 5) {
          detectionHistoryRef.current.shift();
        }

        // Check if we have consistent detections
        if (detectionHistoryRef.current.length >= 3) {
          // Count occurrences of each note in recent history
          const noteCounts = {};
          detectionHistoryRef.current.forEach((note) => {
            noteCounts[note] = (noteCounts[note] || 0) + 1;
          });

          // Find the most common note
          let mostCommonNote = null;
          let maxCount = 0;
          for (const [note, count] of Object.entries(noteCounts)) {
            if (count > maxCount) {
              maxCount = count;
              mostCommonNote = note;
            }
          }

          // Only update display if we have strong consensus (at least 3 out of 5)
          if (mostCommonNote && maxCount >= 3) {
            if (mostCommonNote === stableNoteRef.current) {
              // Same note, keep counting
              stableCountRef.current++;
            } else {
              // Different note detected
              if (maxCount >= 4 || stableCountRef.current < 3) {
                // Switch to new note if very confident or old note wasn't stable
                stableNoteRef.current = mostCommonNote;
                stableCountRef.current = 1;
                setCurrentNote(mostCommonNote);
                setFrequency(detectedFreq);
                setCents(noteInfo.cents);
              }
            }

            // Update cents if same note is stable
            if (mostCommonNote === stableNoteRef.current && stableCountRef.current >= 2) {
              setFrequency(detectedFreq);
              setCents(noteInfo.cents);
            }
          }
        }
      } else {
        // No valid frequency detected - clear history if this persists
        if (detectionHistoryRef.current.length > 0) {
          detectionHistoryRef.current = [];
        }
      }

      rafIdRef.current = requestAnimationFrame(update);
    }

    update();
  }

  function getColorForCents(cents) {
    const absCents = Math.abs(cents);
    if (absCents < 5) return '#4ade80'; // green
    if (absCents < 15) return '#fbbf24'; // yellow
    return '#ef4444'; // red
  }

  function getNoteFrequency(noteName, octave) {
    const noteIndex = NOTE_STRINGS.indexOf(noteName);
    const midiNote = (octave + 1) * 12 + noteIndex;
    return 440 * Math.pow(2, (midiNote - 69) / 12);
  }

  function getFrequencyRange() {
    if (currentNote) {
      // Parse current note (e.g., "A4" -> noteName: "A", octave: 4)
      const match = currentNote.match(/^([A-G]#?)([0-9])$/);
      if (match) {
        const noteName = match[1];
        const octave = parseInt(match[2]);
        const centerFreq = getNoteFrequency(noteName, octave);

        // Show 0.4 semitone in each direction (zoomed in to show quarter-tone precision)
        const semitoneRange = 0.4;
        const minFreq = centerFreq / Math.pow(2, semitoneRange / 12);
        const maxFreq = centerFreq * Math.pow(2, semitoneRange / 12);

        return {
          min: minFreq,
          max: maxFreq,
          centerNote: noteName,
          centerOctave: octave,
        };
      }
    }
    // Default full range when no note detected
    return { min: 60, max: 1200, centerNote: null, centerOctave: null };
  }

  return (
    <div className="tuner-container">
      <div className="tuner-header">
        <h1>Tuner</h1>
        <p className="tuner-subtitle">A precision chromatic tuner with quarter-tone visualization</p>
      </div>

      {error && <div className="tuner-error">{error}</div>}

      {isListening && (
        <>
          {frequencyHistory.length > 0 &&
            (() => {
              const range = getFrequencyRange();
              const rangeSpan = range.max - range.min;

              // Generate note labels for x-axis
              const noteLabels = [];
              if (range.centerNote && range.centerOctave !== null) {
                const centerFreq = getNoteFrequency(range.centerNote, range.centerOctave);
                // Create 3 markers at -0.25, 0, +0.25 semitones (quarter-tones)
                for (let i = -0.25; i <= 0.25; i += 0.25) {
                  const freq = centerFreq * Math.pow(2, i / 12);
                  let label = '';
                  if (i === 0) {
                    label = `${range.centerNote}${range.centerOctave}`;
                  } else if (i === -0.25) {
                    label = '-1/4';
                  } else if (i === 0.25) {
                    label = '+1/4';
                  }
                  noteLabels.push({
                    note: label,
                    frequency: freq,
                    isCenter: i === 0,
                  });
                }
              }

              return (
                <div className="frequency-chart">
                  <h3>Tuner</h3>
                  <svg width="100%" height="300" viewBox="0 0 800 300" preserveAspectRatio="none">
                    {/* Horizontal grid lines */}
                    <line x1="0" y1="125" x2="800" y2="125" stroke="#374151" strokeWidth="1" strokeDasharray="5,5" />
                    <line x1="0" y1="62.5" x2="800" y2="62.5" stroke="#374151" strokeWidth="1" strokeDasharray="5,5" />
                    <line x1="0" y1="187.5" x2="800" y2="187.5" stroke="#374151" strokeWidth="1" strokeDasharray="5,5" />

                    {/* Volume labels (dB) */}
                    <text x="5" y="20" fill="#9ca3af" fontSize="18">0 dB</text>
                    <text x="5" y="132" fill="#9ca3af" fontSize="18">-30 dB</text>
                    <text x="5" y="244" fill="#9ca3af" fontSize="18">-60 dB</text>

                    {/* Draw frequency lines */}
                    {(() => {
                      const now = Date.now();
                      return frequencyHistory
                        .filter((sample) => sample.frequency >= range.min && sample.frequency <= range.max)
                        .map((sample, index) => {
                          const x = ((sample.frequency - range.min) / rangeSpan) * 800;
                          // Map dB to y position: 0 dB = y:0, -60 dB = y:250
                          const clampedDB = Math.max(-60, Math.min(0, sample.volume));
                          const y = ((0 - clampedDB) / 60) * 250;
                          // Calculate opacity with linear fade (fade out over 2 seconds) and scale to max 0.1
                          const age = now - sample.timestamp;
                          const linearFade = Math.max(0, 1 - age / 2000);
                          const opacity = linearFade * 0.3;
                          const color = getColorForCents(0); // Use green as base color

                          return (
                            <line
                              key={index}
                              x1={x}
                              y1="250"
                              x2={x}
                              y2={y}
                              stroke={color}
                              strokeWidth="4"
                              opacity={opacity}
                            />
                          );
                        });
                    })()}

                    {/* Current frequency indicator line */}
                    {frequency > 0 && frequency >= range.min && frequency <= range.max && (
                      <line
                        x1={((frequency - range.min) / rangeSpan) * 800}
                        y1="0"
                        x2={((frequency - range.min) / rangeSpan) * 800}
                        y2="250"
                        stroke="#fff"
                        strokeWidth="2"
                        opacity="0.5"
                      />
                    )}

                    {/* Vertical grid lines at note positions - drawn on top */}
                    {noteLabels.length > 0 &&
                      noteLabels.map((label, idx) => {
                        const x = ((label.frequency - range.min) / rangeSpan) * 800;

                        return (
                          <line
                            key={`vline-${idx}`}
                            x1={x}
                            y1="0"
                            x2={x}
                            y2="250"
                            stroke={label.isCenter ? '#ffffff' : '#6b7280'}
                            strokeWidth={label.isCenter ? '3' : '1.5'}
                            strokeDasharray={label.isCenter ? '' : '5,5'}
                            opacity={label.isCenter ? '1' : '0.5'}
                          />
                        );
                      })}

                    {/* Frequency labels below the chart */}
                    {noteLabels.length > 0 && currentNote
                      ? noteLabels.map((label, idx) => {
                          if (label.note) {
                            const x = ((label.frequency - range.min) / rangeSpan) * 800;

                            return (
                              <text
                                key={idx}
                                x={x}
                                y="280"
                                fill="#9ca3af"
                                fontSize="18"
                                textAnchor="middle"
                                fontWeight="bold"
                              >
                                {label.note}
                              </text>
                            );
                          }
                          return null;
                        })
                      : null}
                  </svg>
                </div>
              );
            })()}

          <div className="tuner-display tuner-display-compact">
            <div className="note-display">
              {currentNote ? (
                <>
                  <div className="note-name">{currentNote}</div>
                  <div className="frequency">{frequency.toFixed(2)} Hz</div>
                </>
              ) : (
                <div className="note-name waiting">Listening...</div>
              )}
            </div>

            <div className="volume-meter-inline">
              <div className="volume-label">Level</div>
              <div className="volume-bar-container">
                <div
                  className="volume-bar-fill"
                  style={{
                    width: `${volume}%`,
                    backgroundColor: volume > 70 ? '#4ade80' : volume > 30 ? '#fbbf24' : '#ef4444',
                  }}
                ></div>
              </div>
              <div className="volume-value">{Math.round(volume)}%</div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default Tuner;
