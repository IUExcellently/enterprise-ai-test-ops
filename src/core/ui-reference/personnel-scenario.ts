/** 以下仅为已知第一方联合夹具版本，不取代既有三种历史模式。 */
export const jointPersonnelModes=['joint-normal','joint-business-fault','joint-ui-fault','joint-double-fault','joint-recovery'] as const;
export type JointPersonnelMode=typeof jointPersonnelModes[number];
export const isJointPersonnelMode=(value:unknown):value is JointPersonnelMode=>typeof value==='string'&&jointPersonnelModes.some(m=>m===value);
