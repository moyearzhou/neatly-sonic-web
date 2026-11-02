const types = new Set(['tap', 'swipe', 'text', 'key', 'wait']);
export function validateSteps(steps) {
  if (!Array.isArray(steps) || steps.length > 200)
    throw new Error('Maximum 200 steps');
  return steps.map((step) => {
    if (
      !types.has(step.type) ||
      typeof step.value !== 'string' ||
      step.value.length > 10000
    )
      throw new Error('Invalid Harmony step');
    if (['tap', 'swipe'].includes(step.type)) {
      const values = step.value.split(',').map(Number);
      if (
        values.length !== (step.type === 'tap' ? 2 : 4) ||
        values.some((n) => !Number.isSafeInteger(n) || n < 0)
      )
        throw new Error('Invalid coordinates');
    }
    if (
      step.type === 'key' &&
      ![
        'Home',
        'Back',
        'Recents',
        'Wake',
        'Power',
        'VolumeUp',
        'VolumeDown',
      ].includes(step.value)
    )
      throw new Error('Invalid navigation key');
    if (
      step.type === 'wait' &&
      (!Number.isFinite(Number(step.value)) ||
        Number(step.value) < 0 ||
        Number(step.value) > 30000)
    )
      throw new Error('Invalid wait');
    return { type: step.type, value: step.value };
  });
}
export function decodePlatformSteps(rows) {
  return validateSteps(
    rows
      .filter((row) => !row.disabled)
      .map((row) => {
        if (
          row.platform !== 6 ||
          row.stepType !== 'harmonyStep' ||
          row.conditionType ||
          row.parentId
        )
          throw new Error('Unsupported platform step; execution cancelled');
        return JSON.parse(row.content);
      })
  );
}
export function encodePlatformStep(step, projectId, caseId) {
  return {
    projectId,
    caseId,
    platform: 6,
    parentId: 0,
    conditionType: 0,
    disabled: 0,
    stepType: 'harmonyStep',
    content: JSON.stringify(validateSteps([step])[0]),
    text: '',
    error: 1,
    elements: [],
  };
}
