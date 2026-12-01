/* 框选方向：往右拖只选完全包裹的物件，往左拖接触即选中 */
export function marqueeContainsOnly(startX: number, currentX: number): boolean {
    return currentX >= startX;
}
