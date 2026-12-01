// What each route sends, from the route model (received.ts): its interceptors, and a body
// `@HttpCode(204)` drops. Pure: the rules report from it.
import type { FileModel, InterceptorRef } from "./model.js";
import type { Problem, RouteView } from "./received.js";

export function interceptorsOf(files: readonly FileModel[], view: RouteView): InterceptorRef[] {
  return [
    ...(view.app?.interceptors ?? []),
    ...files.flatMap((file) => file.appInterceptors),
    ...view.controller.interceptors,
    ...view.route.interceptors,
  ];
}

/** `nestjs/body-dropped-by-204` over every route. */
export function droppedBodyFindings(views: readonly RouteView[]): Problem[] {
  return views.flatMap((view) => {
    const { httpCode } = view.route;
    if (httpCode?.status !== 204 || !view.route.returnsValue) return [];
    return [
      {
        message: `\`${view.route.handler}\` returns a value, but \`${httpCode.written}\` sends no body`,
        hint: "return nothing, or use status 200 to send the value",
        location: view.route.location,
        related: [],
      },
    ];
  });
}
