export const BLOOD_COMPATIBILITY = Object.freeze({
  "A+": ["A+", "A-", "O+", "O-"],
  "A-": ["A-", "O-"],
  "B+": ["B+", "B-", "O+", "O-"],
  "B-": ["B-", "O-"],
  "AB+": ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"],
  "AB-": ["AB-", "A-", "B-", "O-"],
  "O+": ["O+", "O-"],
  "O-": ["O-"],
});

export const BLOOD_GROUPS = Object.freeze(Object.keys(BLOOD_COMPATIBILITY));

export const compatibleDonorGroups = (recipientGroup) =>
  BLOOD_COMPATIBILITY[recipientGroup] ?? [];

export const compatibleRecipientGroups = (donorGroup) =>
  BLOOD_GROUPS.filter((recipientGroup) =>
    BLOOD_COMPATIBILITY[recipientGroup].includes(donorGroup),
  );
