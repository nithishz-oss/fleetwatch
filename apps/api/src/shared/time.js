/** Date → ISO string, keeping null. */
export const iso = (value) => (value ? value.toISOString() : null);
