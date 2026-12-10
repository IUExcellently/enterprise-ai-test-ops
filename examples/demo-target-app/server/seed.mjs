// @ts-check
// 确定性的合成测试数据。每次启动和重置都从这里重新生成，保证多轮执行得到相同的初始状态。
// 这里的账号和密码只用于本机回环地址上的示例应用，不是任何真实系统的凭证（见 ../README.md）。

/** @typedef {'admin' | 'manager' | 'viewer'} Role */
/** @typedef {'active' | 'disabled'} UserStatus */
/**
 * @typedef {object} User
 * @property {number} id
 * @property {string} username
 * @property {string} name
 * @property {string} email
 * @property {Role} role
 * @property {UserStatus} status
 * @property {string | undefined} password  只有可登录的合成账号有密码
 */

/** 参考测试与示例说明共用的合成登录账号。 */
export const ACCOUNTS = Object.freeze({
  admin: { username: 'admin', password: 'Demo-Admin-2026!' },
  manager: { username: 'manager', password: 'Demo-Manager-2026!' },
  viewer: { username: 'viewer', password: 'Demo-Viewer-2026!' },
  disabled: { username: 'dora', password: 'Demo-Dora-2026!' },
});

const OTHER_NAMES = [
  'Ethan Brooks', 'Fiona Clark', 'George Diaz', 'Hannah Evans', 'Ivan Foster', 'Julia Garcia',
  'Kevin Hughes', 'Laura Ito', 'Mason Jones', 'Nora Kim', 'Oscar Lopez', 'Paula Martin',
  'Quinn Nguyen', 'Rosa Ortiz', 'Samuel Park', 'Tina Quinn', 'Umar Reed', 'Vera Stone', 'Will Turner',
];

/** @returns {User[]} 23 个用户，按 id 升序 */
export function seedUsers() {
  /** @type {User[]} */
  const users = [
    { id: 1, username: 'admin', name: 'Alice Admin', email: 'alice.admin@demo.test', role: 'admin', status: 'active', password: ACCOUNTS.admin.password },
    { id: 2, username: 'manager', name: 'Bob Manager', email: 'bob.manager@demo.test', role: 'manager', status: 'active', password: ACCOUNTS.manager.password },
    { id: 3, username: 'viewer', name: 'Carol Viewer', email: 'carol.viewer@demo.test', role: 'viewer', status: 'active', password: ACCOUNTS.viewer.password },
    { id: 4, username: 'dora', name: 'Dora Disabled', email: 'dora.disabled@demo.test', role: 'viewer', status: 'disabled', password: ACCOUNTS.disabled.password },
  ];
  OTHER_NAMES.forEach((name, i) => {
    const [first = '', last = ''] = name.toLowerCase().split(' ');
    users.push({
      id: i + 5,
      username: first,
      name,
      email: `${first}.${last}@demo.test`,
      role: i % 3 === 0 ? 'manager' : 'viewer',
      status: 'active',
      password: undefined,
    });
  });
  return users;
}
