import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'scripts'))
import catac  # noqa: E402
import dolar  # noqa: E402


class Catac(unittest.TestCase):
    TXT = """Tarifa de Referencia de Cereales y Oleaginosas 31 enero 2026
Valor de estadía: $187.847,96
1 8.453,24   51 16.100,00   101 23.990,00
2 8.453,24   52 16.200,00   102 24.100,00
"""

    def test_pares(self):
        pares, confl = catac.pares_desde_texto(self.TXT)
        self.assertEqual(confl, 0)
        self.assertEqual(pares, [(1, 8453.24), (2, 8453.24), (51, 16100.0), (52, 16200.0), (101, 23990.0), (102, 24100.0)])

    def test_fecha(self):
        self.assertEqual(catac.fecha_desde_texto(self.TXT, None), '2026-01-31')
        self.assertEqual(catac.fecha_desde_texto('vigente desde el 10 de abril de 2026', None), '2026-04-10')

    def test_aumento_fuera_de_rango(self):
        ant = [[10, 100.0], [20, 200.0]]
        _, probs = catac.comparar([[10, 114.0], [20, 228.0]], ant)
        self.assertEqual(probs, [])
        _, probs = catac.comparar([[10, 150.0], [20, 300.0]], ant)
        self.assertTrue(probs)
        _, probs = catac.comparar([[10, 90.0], [20, 180.0]], ant)
        self.assertTrue(probs)

    def test_filtro_pdf(self):
        self.assertTrue(catac.es_tarifa_cereales('TARIFA-DE-REFERENCIA-ENERO-2026.pdf'))
        self.assertFalse(catac.es_tarifa_cereales('ACTA-TARIFA-9-ABRIL-2026.pdf'))


class Dolar(unittest.TestCase):
    def test_parsear(self):
        html = ('<div id="divisas"><table><thead><tr><th class="fechaCot">5/12/2026</th><th>Compra</th><th>Venta</th></tr></thead>'
                '<tbody><tr><td class="tit">Dolar U.S.A</td><td>1.450,0000</td><td>1.490,0000</td></tr></tbody></table></div><div id="billetes">')
        self.assertEqual(dolar.parsear(html), {'compra': 1450.0, 'venta': 1490.0, 'fecha': '2026-12-05'})


if __name__ == '__main__':
    unittest.main()
