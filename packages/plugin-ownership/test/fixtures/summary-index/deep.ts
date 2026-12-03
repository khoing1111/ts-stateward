/** `value` is a parameter at every depth, read only in the innermost body. */
export function one(value: string) {
  function two(value: string) {
    function three(value: string) {
      function four(value: string) {
        function five(value: string) {
          function six(value: string) {
            return value.length;
          }
          return six;
        }
        return five;
      }
      return four;
    }
    return three;
  }
  return two;
}
