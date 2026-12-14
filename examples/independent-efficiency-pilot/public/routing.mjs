// 固定工程样例的两条普通客户端路由。
export const routes = [{path:'/'}, {path:'/booking'}];
export function bindBookingRoute(link, enter) {
  function navigate(event) {
    event.preventDefault();
    history.pushState(null, '', routes[1].path);
    enter();
  }
  link.addEventListener('click', navigate);
}
