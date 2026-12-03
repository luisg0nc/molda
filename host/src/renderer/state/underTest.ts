/** Whether the window runs under test: its address has `?test=1`, which main sets under MOLDA_TEST=1. */
export const underTest = (): boolean => typeof window !== 'undefined' && new URLSearchParams(window.location?.search).get('test') === '1'
