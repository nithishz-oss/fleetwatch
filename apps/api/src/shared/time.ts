/** Date → ISO string, keeping null. */
export const iso = (value: Date | null | undefined): string | null => (value ? value.toISOString() : null);
