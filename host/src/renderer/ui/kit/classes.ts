/** The class names that are there, as one `className`. */
export const classes = (...names: Array<string | false | undefined>): string => names.filter(Boolean).join(' ')
