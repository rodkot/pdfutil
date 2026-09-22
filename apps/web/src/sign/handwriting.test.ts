import { fitStrokes, normalise } from './handwriting'

describe('handwriting', () => {
  it('normalises strokes and fits them into a box keeping the aspect ratio', () => {
    const hw = normalise([[[10, 10], [110, 60]], [[60, 10], [60, 60]]])!
    expect(hw.aspect).toBe(2)
    expect(hw.strokes[0]).toEqual([[0, 0], [1, 1]])
    const fitted = fitStrokes(hw, [0, 0, 100, 100])
    // Вписываем изображение с пропорциями 2 к 1 в квадрат на всю ширину и половину высоты, по центру.
    expect(fitted[0]).toEqual([[0, 25], [100, 75]])
    expect(normalise([[[1, 1]]])).toBeNull()
  })
})
